import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { EdgeMedia } from '../electron/edge-media.js';

test('initial read accepts missing revisions; control commands require a real revision', { skip: process.platform !== 'win32' }, async () => {
  let launched = 0;
  const fixture = "process.stdin.setEncoding('utf8');process.stdin.on('data', line => {const a=line.trim().split(' ');console.log(JSON.stringify({available:false,revision:0,position:0,duration:0,title:a.slice(0,3).join(' '),artist:''}))})";
  const launch = (() => { launched++; return spawn(process.execPath, ['-e', fixture], { windowsHide: true }); }) as typeof spawn;
  const bridge = new EdgeMedia('not-used', launch);
  try {
    assert.equal(await bridge.request('read', -2, -1), null);
    assert.equal(launched, 0);
    assert.equal((await bridge.request('read', -1, -1))?.title, 'read -1 -1');
    assert.equal(launched, 1);
    assert.equal(await bridge.request('pause', -1, -1), null);
    assert.equal(await bridge.request('bind', 0, -2), null);
    assert.equal((await bridge.request('read', 0, -1))?.title, 'read 0 -1');
  } finally { bridge.close(); }
});
