import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase'
import { sendPush } from './push'

// Telepon 1-ke-1 (suara/video) dengan WebRTC. Sinyal lewat Supabase Realtime (channel privat
// "call:<id percakapan>", dijaga RLS). TURN opsional lewat VITE_TURN_URL / _USER / _PASS.
function iceServers() {
  const list = [{ urls: 'stun:stun.l.google.com:19302' }]
  const url = import.meta.env.VITE_TURN_URL
  if (url) {
    list.push({
      urls: url.split(',').map((u) => u.trim()).filter(Boolean),
      username: import.meta.env.VITE_TURN_USER,
      credential: import.meta.env.VITE_TURN_PASS,
    })
  }
  return list
}

async function getMedia(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Browser ini tidak mendukung panggilan. Buka lewat alamat https.')
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      video: video ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } } : false,
    })
  } catch {
    throw new Error(video ? 'Izin kamera/mikrofon ditolak.' : 'Izin mikrofon ditolak.')
  }
}

export function useCalls(me, convs, onLogged) {
  const [call, setCall] = useState(null) // { convId, peerId, callId, video, dir, status, since, note }
  const [local, setLocal] = useState(null)
  const [remote, setRemote] = useState(null)
  const [muted, setMuted] = useState(false)
  const [camOff, setCamOff] = useState(false)
  const [facing, setFacing] = useState('user')   // kamera aktif: 'user' (depan) / 'environment' (belakang)
  const [canFlip, setCanFlip] = useState(false)

  const chans = useRef(new Map())
  const cur = useRef(null)
  const pc = useRef(null)
  const stream = useRef(null)
  const queued = useRef([])
  const timer = useRef(null)
  const inviteTimer = useRef(null)
  const done = useRef(new Set()) // panggilan yang sudah selesai: undangan ulang diabaikan
  const handleRef = useRef(() => {})
  const connectedAt = useRef(null)
  const camOffRef = useRef(false)
  const onLoggedRef = useRef(onLogged)
  onLoggedRef.current = onLogged

  const send = (convId, payload) =>
    chans.current.get(convId)?.send({ type: 'broadcast', event: 'sig', payload: { ...payload, from: me } })

  function cleanup() {
    clearTimeout(timer.current)
    clearInterval(inviteTimer.current)
    pc.current?.close()
    pc.current = null
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    queued.current = []
    cur.current = null
    connectedAt.current = null
    camOffRef.current = false
    setLocal(null); setRemote(null); setMuted(false); setCamOff(false); setFacing('user'); setCanFlip(false)
  }

  // status = hasil bila panggilan tidak sempat tersambung. Hanya penelepon yang mencatat riwayat.
  function finish(note, status) {
    const c = cur.current
    if (c) done.current.add(c.callId)
    if (c && c.dir === 'out') {
      const connected = !!connectedAt.current
      supabase
        .rpc('log_call', {
          p_id: c.callId, p_conv: c.convId, p_video: !!c.video,
          p_status: connected ? 'completed' : status || 'failed',
          p_duration: connected ? Math.floor((Date.now() - connectedAt.current) / 1000) : 0,
        })
        .then(() => onLoggedRef.current?.())
    }
    cleanup()
    if (note && c) {
      setCall({ ...c, status: 'ended', note })
      setTimeout(() => setCall((x) => (x && x.status === 'ended' ? null : x)), 2500)
    } else {
      setCall(null)
    }
  }

  // Bitrate lebih tinggi agar gambar tajam dan suara jernih (browser menurunkannya sendiri bila jaringan lemah).
  function tune(p) {
    for (const sd of p.getSenders()) {
      if (!sd.track) continue
      try {
        const prm = sd.getParameters()
        if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}]
        if (sd.track.kind === 'video') {
          prm.encodings[0].maxBitrate = 2_500_000
          prm.encodings[0].maxFramerate = 30
          prm.degradationPreference = 'balanced'
        } else {
          prm.encodings[0].maxBitrate = 48_000
        }
        sd.setParameters(prm).catch(() => {})
      } catch {}
    }
  }

  function makePc(convId) {
    const p = new RTCPeerConnection({ iceServers: iceServers() })
    stream.current.getTracks().forEach((t) => {
      if (t.kind === 'video') t.contentHint = 'motion'
      p.addTrack(t, stream.current)
    })
    tune(p)
    p.ontrack = (e) => setRemote(e.streams[0] || null)
    p.onicecandidate = (e) => {
      if (e.candidate) send(convId, { type: 'ice', callId: cur.current?.callId, candidate: e.candidate.toJSON() })
    }
    p.onconnectionstatechange = () => {
      if (pc.current !== p) return
      if (p.connectionState === 'connected') {
        connectedAt.current = connectedAt.current || Date.now()
        tune(p) // bitrate hanya bisa diatur setelah negosiasi selesai
        setCall((c) => c && { ...c, status: 'active', since: c.since || connectedAt.current })
      }
      if (p.connectionState === 'failed') finish('Koneksi terputus', 'failed')
      if (p.connectionState === 'disconnected') {
        setTimeout(() => { if (pc.current === p && p.connectionState === 'disconnected') finish('Koneksi terputus', 'failed') }, 8000)
      }
    }
    pc.current = p
    return p
  }

  async function drain() {
    const p = pc.current
    for (const c of queued.current.splice(0)) { try { await p.addIceCandidate(c) } catch {} }
  }

  async function onSignal(convId, p) {
    if (!p || p.from === me) return
    const c = cur.current
    const same = c && c.callId === p.callId
    switch (p.type) {
      case 'invite':
        if (same || done.current.has(p.callId)) return // undangan ulang untuk panggilan yang sama
        if (c) { send(convId, { type: 'busy', callId: p.callId }); return }
        cur.current = { convId, peerId: p.from, callId: p.callId, video: !!p.video, dir: 'in' }
        setCall({ ...cur.current, status: 'incoming' })
        timer.current = setTimeout(() => finish('Panggilan terlewat'), 50000)
        break
      case 'cancel':
        if (same && c.dir === 'in' && !pc.current) finish('Panggilan tidak terjawab')
        break
      case 'busy': if (same) finish('Sedang dalam panggilan lain', 'missed'); break
      case 'reject': if (same) finish('Panggilan ditolak', 'declined'); break
      case 'end': if (same) finish('Panggilan berakhir', 'failed'); break
      case 'accept':
        if (same && c.dir === 'out' && !pc.current) {
          clearTimeout(timer.current)
          setCall((x) => x && { ...x, status: 'connecting' })
          const peer = makePc(convId)
          const offer = await peer.createOffer()
          await peer.setLocalDescription(offer)
          send(convId, { type: 'offer', callId: c.callId, sdp: peer.localDescription.toJSON() })
        }
        break
      case 'offer':
        if (same && c.dir === 'in' && pc.current) {
          await pc.current.setRemoteDescription(p.sdp)
          await drain()
          const answer = await pc.current.createAnswer()
          await pc.current.setLocalDescription(answer)
          send(convId, { type: 'answer', callId: c.callId, sdp: pc.current.localDescription.toJSON() })
        }
        break
      case 'answer':
        if (same && c.dir === 'out' && pc.current) {
          await pc.current.setRemoteDescription(p.sdp)
          await drain()
        }
        break
      case 'ice':
        if (same && pc.current) {
          if (pc.current.remoteDescription) { try { await pc.current.addIceCandidate(p.candidate) } catch {} }
          else queued.current.push(p.candidate)
        }
        break
    }
  }
  handleRef.current = onSignal

  // Dengarkan sinyal di setiap percakapan pribadi.
  const ids = useMemo(() => (convs || []).filter((c) => !c.is_group).map((c) => c.id).sort().join(','), [convs])
  useEffect(() => {
    const want = new Set(ids ? ids.split(',') : [])
    for (const [id, ch] of chans.current) {
      if (!want.has(id)) { supabase.removeChannel(ch); chans.current.delete(id) }
    }
    for (const id of want) {
      if (chans.current.has(id)) continue
      const ch = supabase.channel('call:' + id, { config: { private: true } })
      ch.on('broadcast', { event: 'sig' }, ({ payload }) => handleRef.current(id, payload)).subscribe()
      chans.current.set(id, ch)
    }
  }, [ids])

  useEffect(() => () => {
    cleanup()
    for (const ch of chans.current.values()) supabase.removeChannel(ch)
    chans.current.clear()
  }, [])

  async function startCall(conv, video) {
    if (cur.current) return
    const peer = (conv.members || []).find((m) => m.id !== me)
    if (conv.is_group || !peer) return
    const callId = crypto.randomUUID()
    cur.current = { convId: conv.id, peerId: peer.id, callId, video, dir: 'out' }
    try {
      stream.current = await getMedia(video)
    } catch (e) {
      cur.current = null
      throw e
    }
    setLocal(stream.current)
    detectFlip(video)
    setCall({ ...cur.current, status: 'ringing' })
    send(conv.id, { type: 'invite', callId, video })
    sendPush({ conversation_id: conv.id, kind: 'call', video: !!video, call_id: callId })
    // Undangan diulang agar lawan bicara yang baru membuka aplikasi dari notifikasi tetap ikut berdering.
    clearInterval(inviteTimer.current)
    inviteTimer.current = setInterval(() => {
      if (cur.current?.callId === callId && !pc.current) send(conv.id, { type: 'invite', callId, video })
      else clearInterval(inviteTimer.current)
    }, 3000)
    timer.current = setTimeout(() => {
      send(conv.id, { type: 'cancel', callId })
      finish('Tidak dijawab', 'missed')
    }, 45000)
  }

  async function accept() {
    const c = cur.current
    if (!c || c.dir !== 'in' || pc.current) return
    clearTimeout(timer.current)
    try {
      stream.current = await getMedia(c.video)
    } catch (e) {
      send(c.convId, { type: 'reject', callId: c.callId })
      finish(e.message)
      return
    }
    setLocal(stream.current)
    detectFlip(c.video)
    setCall((x) => x && { ...x, status: 'connecting' })
    makePc(c.convId)
    send(c.convId, { type: 'accept', callId: c.callId })
  }

  function decline() {
    const c = cur.current
    if (c) send(c.convId, { type: 'reject', callId: c.callId })
    finish(null)
  }

  function hangup() {
    const c = cur.current
    if (c) send(c.convId, { type: c.dir === 'out' && !pc.current ? 'cancel' : 'end', callId: c.callId })
    finish(null, 'cancelled')
  }

  function toggleMute() {
    const t = stream.current?.getAudioTracks()[0]
    if (t) { t.enabled = !t.enabled; setMuted(!t.enabled) }
  }

  function toggleCam() {
    const t = stream.current?.getVideoTracks()[0]
    if (t) { t.enabled = !t.enabled; camOffRef.current = !t.enabled; setCamOff(!t.enabled) }
  }

  // Tombol putar kamera hanya tampil bila perangkat punya lebih dari satu kamera.
  function detectFlip(video) {
    if (!video || !navigator.mediaDevices?.enumerateDevices) return
    navigator.mediaDevices.enumerateDevices()
      .then((d) => setCanFlip(d.filter((x) => x.kind === 'videoinput').length > 1))
      .catch(() => {})
  }

  // Ganti kamera depan <-> belakang tanpa memutus panggilan.
  async function flipCamera() {
    const st = stream.current
    const old = st?.getVideoTracks()[0]
    if (!st || !old || !cur.current?.video) return
    const next = facing === 'user' ? 'environment' : 'user'
    old.stop() // beberapa HP hanya mengizinkan satu kamera terbuka
    let nt = null
    const hd = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }
    for (const v of [{ ...hd, facingMode: { exact: next } }, { ...hd, facingMode: next }]) {
      try { nt = (await navigator.mediaDevices.getUserMedia({ video: v })).getVideoTracks()[0]; break } catch {}
    }
    if (!nt) { // gagal: kembalikan kamera semula
      try { nt = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } })).getVideoTracks()[0] } catch {}
      if (!nt) throw new Error('Kamera tidak bisa diakses.')
      st.removeTrack(old); st.addTrack(nt)
      pc.current?.getSenders().find((x) => x.track === null || x.track?.kind === 'video')?.replaceTrack(nt)
      setLocal(new MediaStream(st.getTracks()))
      throw new Error('Kamera lain tidak tersedia di perangkat ini.')
    }
    nt.contentHint = 'motion'
    nt.enabled = !camOffRef.current
    const sender = pc.current?.getSenders().find((x) => x.track === null || x.track?.kind === 'video')
    if (sender) await sender.replaceTrack(nt)
    st.removeTrack(old); st.addTrack(nt)
    setFacing(next)
    setLocal(new MediaStream(st.getTracks()))
  }

  return { call, local, remote, muted, camOff, facing, canFlip, flipCamera, startCall, accept, decline, hangup, toggleMute, toggleCam }
}
