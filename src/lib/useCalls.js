import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase'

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
    return await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user' } : false })
  } catch {
    throw new Error(video ? 'Izin kamera/mikrofon ditolak.' : 'Izin mikrofon ditolak.')
  }
}

export function useCalls(me, convs) {
  const [call, setCall] = useState(null) // { convId, peerId, callId, video, dir, status, since, note }
  const [local, setLocal] = useState(null)
  const [remote, setRemote] = useState(null)
  const [muted, setMuted] = useState(false)
  const [camOff, setCamOff] = useState(false)

  const chans = useRef(new Map())
  const cur = useRef(null)
  const pc = useRef(null)
  const stream = useRef(null)
  const queued = useRef([])
  const timer = useRef(null)
  const handleRef = useRef(() => {})

  const send = (convId, payload) =>
    chans.current.get(convId)?.send({ type: 'broadcast', event: 'sig', payload: { ...payload, from: me } })

  function cleanup() {
    clearTimeout(timer.current)
    pc.current?.close()
    pc.current = null
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    queued.current = []
    cur.current = null
    setLocal(null); setRemote(null); setMuted(false); setCamOff(false)
  }

  function finish(note) {
    const c = cur.current
    cleanup()
    if (note && c) {
      setCall({ ...c, status: 'ended', note })
      setTimeout(() => setCall((x) => (x && x.status === 'ended' ? null : x)), 2500)
    } else {
      setCall(null)
    }
  }

  function makePc(convId) {
    const p = new RTCPeerConnection({ iceServers: iceServers() })
    stream.current.getTracks().forEach((t) => p.addTrack(t, stream.current))
    p.ontrack = (e) => setRemote(e.streams[0] || null)
    p.onicecandidate = (e) => {
      if (e.candidate) send(convId, { type: 'ice', callId: cur.current?.callId, candidate: e.candidate.toJSON() })
    }
    p.onconnectionstatechange = () => {
      if (pc.current !== p) return
      if (p.connectionState === 'connected') setCall((c) => c && { ...c, status: 'active', since: c.since || Date.now() })
      if (p.connectionState === 'failed') finish('Koneksi terputus')
      if (p.connectionState === 'disconnected') {
        setTimeout(() => { if (pc.current === p && p.connectionState === 'disconnected') finish('Koneksi terputus') }, 8000)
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
        if (c) { send(convId, { type: 'busy', callId: p.callId }); return }
        cur.current = { convId, peerId: p.from, callId: p.callId, video: !!p.video, dir: 'in' }
        setCall({ ...cur.current, status: 'incoming' })
        timer.current = setTimeout(() => finish('Panggilan terlewat'), 50000)
        break
      case 'cancel':
        if (same && c.dir === 'in' && !pc.current) finish('Panggilan tidak terjawab')
        break
      case 'busy': if (same) finish('Sedang dalam panggilan lain'); break
      case 'reject': if (same) finish('Panggilan ditolak'); break
      case 'end': if (same) finish('Panggilan berakhir'); break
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
    setCall({ ...cur.current, status: 'ringing' })
    send(conv.id, { type: 'invite', callId, video })
    timer.current = setTimeout(() => {
      send(conv.id, { type: 'cancel', callId })
      finish('Tidak dijawab')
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
    finish(null)
  }

  function toggleMute() {
    const t = stream.current?.getAudioTracks()[0]
    if (t) { t.enabled = !t.enabled; setMuted(!t.enabled) }
  }

  function toggleCam() {
    const t = stream.current?.getVideoTracks()[0]
    if (t) { t.enabled = !t.enabled; setCamOff(!t.enabled) }
  }

  return { call, local, remote, muted, camOff, startCall, accept, decline, hangup, toggleMute, toggleCam }
}
