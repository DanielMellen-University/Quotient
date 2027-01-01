// This tiny entry module does not load the renderer or CSS on 2D pages.
const opener = document.getElementById('graph3d-open')
const dialog = document.getElementById('graph3d-dialog')
if (opener && dialog) {
  const close = dialog.querySelector('[data-graph3d-close]')
  const status = dialog.querySelector('[data-graph3d-status]')
  let assets, pending = false, release

  function loadAssets() {
    if (assets) return assets
    const style = document.createElement('link')
    style.rel = 'stylesheet'
    style.href = new URL('graph3d.css', import.meta.url)
    const stylesheet = new Promise((resolve, reject) => {
      style.addEventListener('load', resolve, { once: true })
      style.addEventListener('error', reject, { once: true })
    })
    document.head.append(style)
    assets = Promise.all([import('./graph3d-ui.js'), stylesheet]).then(([module]) => module)
    return assets
  }

  opener.addEventListener('click', async () => {
    if (pending || dialog.open) return
    pending = true
    opener.setAttribute('aria-busy', 'true')
    try {
      const { mountViewport } = await loadAssets()
      if (opener.getClientRects().length === 0) return
      dialog.showModal()
      release = mountViewport(dialog)
    } catch {
      if (opener.getClientRects().length === 0) return
      if (!dialog.open) dialog.showModal()
      status.hidden = false
      status.textContent = '3D could not load. Try reloading the page. The 2D graph is still available.'
    } finally {
      pending = false
      opener.removeAttribute('aria-busy')
    }
  })
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close() })
  // The native modal handles Escape and focus. Its keyboard events must not
  // also reach the host's document-level Graph and Solve shortcuts.
  dialog.addEventListener('keydown', event => event.stopPropagation())
  dialog.addEventListener('close', () => {
    release?.()
    release = null
    if (opener.getClientRects().length) opener.focus({ preventScroll: true })
  })
}
