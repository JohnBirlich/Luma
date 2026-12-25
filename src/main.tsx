import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import App from './App';
import { startDiagnostics } from './data/diagnostics';
import './styles.css';
import './scenes.css';
import './components/home.css';
import './macos.css';
import './liquid-glass.css';
import './themes.css';
import './track-art-scene.css';
import './seasonal.css';

startDiagnostics();
createRoot(document.getElementById('root')!).render(<App />);
