// Run with node tests/loading-recovery.cjs.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const timers = [];
class DCLogic {
  setState(value, done) {
    this.state = {...this.state, ...(typeof value === 'function' ? value(this.state) : value)};
    done?.();
  }
}
const Component = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8') + '\nComponent;', {
  DCLogic, React: {createElement: () => ({})}, window: {KITA_AUTH: {}}, AbortController,
  setTimeout: callback => { timers.push(callback); return timers.length; }, clearTimeout: () => {},
  crypto: {randomUUID: () => 'test'},
});
const hangingFetch = (url, options) => new Promise((resolve, reject) => {
  options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), {name: 'AbortError'})));
});
module.exports = (async () => {
  const app = new Component();
  app.state = {...app.state, pendingLoads: 0, role: 'admin', authenticatedUser: {id: 1}};
  app.sessionFetch = hangingFetch;
  const first = app.reloadCatalog();
  const second = app.reloadCatalog().catch(e => e.message);
  await first;
  assert.equal(app.state.dataError || '', '', 'Superseded requests must not display an error');
  timers.at(-1)();
  assert.match(await second, /Loading took too long/);
  assert.equal(app.state.pendingLoads, 0);
  const notifications = app.reloadNotifications();
  timers.at(-1)();
  await notifications;
  assert.equal(app.state.notificationLoading, false);
  assert.equal(app.notificationsBusy, false);
  assert.match(app.state.notificationError, /Notifications took too long/);
  console.log('Loading recovery checks passed');
})();
