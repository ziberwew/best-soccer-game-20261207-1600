// input.js — keyboard + mouse for the browser build. Keys are read live
// (held state) while edges (pressed this frame) are consumed once by the
// match step, so a tap passes once and a hold charges a shot.

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint',
  Space: 'pass',
  KeyX: 'through',
  KeyC: 'shoot',
  KeyT: 'tackle',
  KeyF: 'press',
  KeyQ: 'switch',
  KeyP: 'pause', Escape: 'pause',
  Digit1: 'choice0', Digit2: 'choice1', Digit3: 'choice2', Digit4: 'choice3',
};

export function createInput(canvas) {
  const input = {
    keys: {},
    pressed: {}, // edge flags, cleared by takeEdges()
    mouse: { x: 0, y: 0, down: false, clicked: false },
    move: { x: 0, y: 0 },
    sprint: false,
    press: false,
    shootHeld: false,
    shootReleased: false,
    passPressed: false,
    throughPressed: false,
    tacklePressed: false,
    switchPressed: false,
    pauseToggle: false,
    choice: null,
    confirm: false,
    mouseClicked: false,
    restartMatch: false,
  };

  function onKey(e, down) {
    const name = KEYMAP[e.code];
    if (!name) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (down && !input.keys[name]) input.pressed[name] = true;
    input.keys[name] = down;
    if (e.code === 'KeyC' && !down) input.shootReleased = true; // release fires the charged shot
  }
  window.addEventListener('keydown', (e) => {
    onKey(e, true);
    if (e.code === 'KeyR') input.restartMatch = true;
    if (e.code === 'Enter') input.confirm = true;
  });
  window.addEventListener('keyup', (e) => onKey(e, false));

  function mousePos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
  }
  canvas.addEventListener('mousemove', (e) => {
    const p = mousePos(e);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
  });
  canvas.addEventListener('mousedown', (e) => {
    const p = mousePos(e);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
    input.mouse.down = true;
    input.mouse.clicked = true;
    input.mouseClicked = true;
  });
  window.addEventListener('mouseup', () => {
    input.mouse.down = false;
  });
  return input;
}

// Read the live state into the per-frame shape the match consumes, then
// clear the edges. Called once per animation frame by main.js.
export function pollInput(input) {
  const k = input.keys;
  const move = { x: 0, y: 0 };
  if (k.left) move.x -= 1;
  if (k.right) move.x += 1;
  if (k.up) move.y -= 1;
  if (k.down) move.y += 1;
  const len = Math.hypot(move.x, move.y);
  if (len > 0) {
    move.x /= len;
    move.y /= len;
  }
  const out = {
    move,
    sprint: !!k.sprint,
    press: !!k.press,
    shootHeld: !!k.shoot,
    shootReleased: input.shootReleased,
    passPressed: !!input.pressed.pass,
    throughPressed: !!input.pressed.through,
    tacklePressed: !!input.pressed.tackle,
    switchPressed: !!input.pressed.switch,
    pauseToggle: !!input.pressed.pause,
    choice: input.pressed.choice0 ? 0 : input.pressed.choice1 ? 1 : input.pressed.choice2 ? 2 : input.pressed.choice3 ? 3 : null,
    confirm: input.confirm || !!input.pressed.pass || input.mouseClicked, // click also confirms (set pieces, menus)
    mouse: input.mouse,
    mouseClicked: input.mouseClicked,
    restartMatch: input.restartMatch,
  };
  input.pressed = {};
  input.shootReleased = false;
  input.confirm = false;
  input.mouseClicked = false;
  input.mouse.clicked = false;
  input.restartMatch = false;
  return out;
}
