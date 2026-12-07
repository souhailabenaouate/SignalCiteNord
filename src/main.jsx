import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import 'leaflet/dist/leaflet.css'
import './styles.css'
import App from './App'
import { Provider } from './store'

createRoot(document.getElementById('root')).render(
  <BrowserRouter><Provider><App /></Provider></BrowserRouter>
)
