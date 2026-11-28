'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const timers = new Map();
let nextTimerId = 1;
let currentTime = 0;

class AudioParam {
  constructor(value) {
    this.value = value;
    this.values = [];
  }

  setValueAtTime(value) {
    this.value = value;
    this.values.push({time: currentTime, value});
  }
}

class BufferSource {
  constructor() {
    this.playbackRate = new AudioParam(1);
    this.started = null;
    this.stopped = false;
  }

  start(when, offset, duration) {
    this.started = {when, offset, duration};
  }

  noteGrainOn(when, offset, duration) {
    this.start(when, offset, duration);
  }

  stop() {
    this.stopped = true;
  }

  noteOff() {
    this.stop();
  }

  connect() {}
  disconnect() {}
}

class AudioNode {
  constructor() {
    this.gain = new AudioParam(1);
    this.bufferSource = null;
  }

  connect() {}
  disconnect() {}
}

class PannerNode extends AudioNode {
  constructor() {
    super();
    this.pan = undefined;
    this.positionX = new AudioParam(0);
    this.positionY = new AudioParam(0);
    this.positionZ = new AudioParam(0);
    this.orientationX = new AudioParam(1);
    this.orientationY = new AudioParam(0);
    this.orientationZ = new AudioParam(0);
  }

  setPosition(x, y, z) {
    this.positionX.value = x;
    this.positionY.value = y;
    this.positionZ.value = z;
  }

  setOrientation(x, y, z) {
    this.orientationX.value = x;
    this.orientationY.value = y;
    this.orientationZ.value = z;
  }
}

class AudioContext {
  constructor() {
    this.state = 'running';
    this.destination = {};
    this.listener = {};
    this.sampleRate = 44100;
  }

  get currentTimeValue() {
    return currentTime;
  }

  createBuffer(channels, length) {
    return {numberOfChannels: channels, length};
  }

  createGain() {
    return new AudioNode();
  }

  createPanner() {
    return new PannerNode();
  }

  createBufferSource() {
    return new BufferSource();
  }

  createStereoPanner() {
    const node = new AudioNode();
    node.pan = new AudioParam(0);
    return node;
  }
}

Object.defineProperty(AudioContext.prototype, 'currentTime', {
  get() {
    return currentTime;
  },
  enumerable: true,
  configurable: true
});

const sandbox = {
  AudioContext,
  Audio: function() {
    this.muted = false;
    this.canPlayType = () => 'maybe';
  },
  console,
  document: {addEventListener() {}, removeEventListener() {}},
  navigator: {userAgent: 'node', platform: 'node', appVersion: '', vendor: ''},
  window: {location: {protocol: 'http:'}, navigator: {userAgent: 'node', platform: 'node', appVersion: '', vendor: ''}},
  setTimeout(fn, delay) {
    const id = nextTimerId++;
    timers.set(id, {fn, delay, due: currentTime * 1000 + delay});
    return id;
  },
  clearTimeout(id) {
    timers.delete(id);
  },
  setInterval() { return 0; },
  clearInterval() {},
  XMLHttpRequest: function() {
    throw new Error('Network loading is not used by this test.');
  }
};
sandbox.global = sandbox;
vm.createContext(sandbox);

vm.runInContext(fs.readFileSync(`${__dirname}/../../dist/howler.js`, 'utf8'), sandbox);
const {Howler, Howl} = sandbox;

function advance(seconds) {
  currentTime += seconds;
  let due = [...timers.entries()].filter(([, timer]) => timer.due <= currentTime * 1000);
  while (due.length) {
    for (const [id, timer] of due) {
      timers.delete(id);
      timer.fn();
    }
    due = [...timers.entries()].filter(([, timer]) => timer.due <= currentTime * 1000);
  }
}

function loadedHowl(sprite) {
  Howler.speedOfSound(100);
  const howl = new Howl({
    src: ['test.webm'],
    preload: false,
    sprite
  });
  assert.strictEqual(howl.speedOfSound(), 100);
  assert.strictEqual(Howler.speedOfSound(), 100);
  howl._state = 'loaded';
  howl._duration = 2;
  return howl;
}

const ends = [];
const howl = loadedHowl({
  footsteps: [0, 1000],
  prompt: [1000, 1000]
});
howl.on('end', id => ends.push({id, time: currentTime}));

const footsteps = howl.play('footsteps');
const prompt = howl.play('prompt');
howl.pos(20, 0, 0, footsteps);

advance(0.2);
assert.strictEqual(howl.rate(footsteps), 1);
assert.strictEqual(howl.rate(prompt), 1);
assert.strictEqual(howl.seek(footsteps), 0.2);
assert.strictEqual(howl.seek(prompt), 1.2);
assert.deepEqual(howl._soundById(footsteps)._pos, [20, 0, 0]);
assert.deepEqual(Howler.pos(), [0, 0, 0]);

howl.pos(10, 0, 0, footsteps);
const footSound = howl._soundById(footsteps);
const promptSound = howl._soundById(prompt);
assert.strictEqual(howl.rate(footsteps), 1);
assert.strictEqual(howl.rate(prompt), 1);
assert.strictEqual(footSound._node.bufferSource.playbackRate.value, 2);
assert.strictEqual(promptSound._node.bufferSource.playbackRate.value, 1);
assert.strictEqual(howl.seek(footsteps), 0.2);
howl.rate(1.5, footsteps);
assert.strictEqual(howl.rate(footsteps), 1.5);
assert.strictEqual(footSound._node.bufferSource.playbackRate.value, 3);
howl.rate(1, footsteps);
assert.strictEqual(footSound._node.bufferSource.playbackRate.value, 2);
assert.deepEqual(howl._soundById(footsteps)._velocity, [-50, 0, 0]);
assert.deepEqual(howl._soundById(prompt)._velocity, [0, 0, 0]);

advance(0.2);
assert.ok(Math.abs(howl.seek(footsteps) - 0.6) < 1e-10);
assert.strictEqual(howl.seek(prompt), 1.4);
assert.strictEqual(footSound._node.bufferSource.playbackRate.value, 2);
assert.strictEqual(promptSound._node.bufferSource.playbackRate.value, 1);
assert.strictEqual(ends.length, 0);

howl.pos(10, 0, 0, footsteps);
assert.deepEqual(howl._soundById(footsteps)._velocity, [0, 0, 0]);
assert.strictEqual(footSound._node.bufferSource.playbackRate.value, 1);
assert.ok(Math.abs(howl.seek(footsteps) - 0.6) < 1e-10);

advance(0.4);
assert.strictEqual(currentTime, 0.8);
assert.deepEqual(ends, [{id: footsteps, time: 0.8}]);
assert.strictEqual(howl.seek(prompt), 1.8);

advance(0.2);
assert.strictEqual(currentTime, 1);
assert.deepEqual(ends, [
  {id: footsteps, time: 0.8},
  {id: prompt, time: 1}
]);
assert.deepEqual(howl._soundById(footsteps)._pos, [10, 0, 0]);
assert.deepEqual(Howler.pos(), [0, 0, 0]);

console.log('spatial doppler test passed');
