import { Game } from './game/game';

const bar = document.getElementById('bootbar')!, msg = document.getElementById('bootmsg')!;
const game = new Game(document.getElementById('view') as HTMLCanvasElement);
(window as any).__game = game;
game.boot((f, label) => { bar.style.width = `${Math.round(f * 100)}%`; msg.textContent = label; })
  .then(() => { document.getElementById('boot')!.remove(); (window as any).__ready = true; })
  .catch((e) => { console.error(e); msg.textContent = 'The map could not be loaded: ' + e.message; });
