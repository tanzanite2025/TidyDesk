import React, { type ComponentType } from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'

const params = new URLSearchParams(window.location.search);
const mode = params.get('mode');

const root = ReactDOM.createRoot(document.getElementById('root')!);

async function resolveAppComponent(): Promise<ComponentType> {
  if (mode === 'bootstrap') {
    return () => null;
  }

  return (await import('./App.tsx')).default;
}

void resolveAppComponent()
  .then(async AppComponent => {
    if (mode !== 'bootstrap') {
      await document.fonts.load('400 16px "MapleUICJK"');
    }
    root.render(
      <React.StrictMode>
        <AppComponent />
      </React.StrictMode>,
    )
  })
  .catch(error => {
    console.error('[TIDYDESK] Failed to bootstrap app:', error)
    root.render(
      <React.StrictMode>
        <div className="grid h-screen place-items-center bg-slate-50 text-sm font-medium text-rose-600">
          启动失败：{error instanceof Error ? error.message : String(error)}
        </div>
      </React.StrictMode>,
    )
  })
