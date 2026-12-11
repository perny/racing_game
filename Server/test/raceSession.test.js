import test from 'node:test';
import assert from 'node:assert/strict';
import {RaceSession} from '../public/js/raceSession.js';
test('pairing starts countdown and disconnect cancels it before GO',()=>{
  const race=new RaceSession();
  race.pair(100); assert.equal(race.mode,'countdown');
  race.tick(3099); assert.equal(race.mode,'countdown');
  race.disconnect(); race.tick(4000); assert.equal(race.mode,'pairing');
});
test('controls apply only after GO, and stale frames trigger safe braking',()=>{
  const race=new RaceSession(); race.pair(0); race.control({steer:.5,throttle:1,brake:0},2900);
  assert.equal(race.input(2900).throttle,0);
  race.tick(3000); assert.equal(race.input(3000).throttle,1);
  assert.equal(race.input(3400).brake,1); assert.equal(race.safeStop(3400),true);
  race.control({steer:0,throttle:0,brake:0},3500); assert.equal(race.safeStop(3500),false);
});
test('keyboard mode remains playable without phone, phone can take over with a fresh countdown',()=>{
  const race=new RaceSession();race.keyboard(0);race.tick(3000);
  assert.equal(race.mode,'racing'); assert.equal(race.source,'keyboard');
  race.pair(5000); assert.equal(race.mode,'countdown');assert.equal(race.source,'controller');
});
