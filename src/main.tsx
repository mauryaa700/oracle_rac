import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

// drei's <Html> can try to detach its label element a second time when a Canvas unmounts on a
// route change (the element is already detached by then). Ignore only that harmless case.
const removeChild = Node.prototype.removeChild
Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
  if (child.parentNode === null) return child
  return removeChild.call(this, child) as T
}

// Links from before the router used plain hashes (#explorer, #glossary…): map them to routes.
const legacy: Record<string, string> = { '#explorer': '#/learn', '#learning-path': '#/learning-path', '#compare': '#/compare', '#glossary': '#/glossary' }
if (legacy[window.location.hash]) window.location.hash = legacy[window.location.hash]

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
