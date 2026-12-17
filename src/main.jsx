import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

// Tautan konfirmasi email yang kedaluwarsa/terpakai meninggalkan #error=... di alamat; bersihkan agar rapi.
if (/[#&]error=/.test(window.location.hash)) {
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
