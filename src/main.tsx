import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import './index.css';
import App from './App';
import { ThemeProvider } from './context/ThemeContext';
import { requestPersistentStorage } from './db/db';
import { initKeyStore } from './services/apiKeyStore';
import { initGateway } from './services/gateway';
import { finishSignIn } from './services/teamSession';
import { prepareSharing, startSync } from './services/teamSync';
import { toast } from './lib/toast';

void requestPersistentStorage();
// Moves any old plain-text key into the encrypted store and unlocks device-bound keys before the first AI call.
prepareSharing();
const keysReady = initKeyStore();
// Turns on change capture before anyone can edit, then sends and fetches once the saved session can be read.
void keysReady.finally(async () => {
  initGateway();
  const signedIn = await finishSignIn();
  if (signedIn) toast(signedIn.message, signedIn.ok ? 'ok' : 'error');
  startSync();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <HashRouter>
        <App />
      </HashRouter>
    </ThemeProvider>
  </StrictMode>,
);
