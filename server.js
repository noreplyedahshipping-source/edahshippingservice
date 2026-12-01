const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const app = require('./src/app');
const { initializeJsonStore } = require('./src/services/jsonStore');
const { seedDefaultAdmin } = require('./src/services/seedAdmin');
const { startWalletActivityEmailWorker } = require('./src/services/walletStore');
const port = Number(process.env.PORT || 3000);

initializeJsonStore().then(seedDefaultAdmin).then(() => {
  app.startBackgroundWorkers?.();
  startWalletActivityEmailWorker();
  app.listen(port, '0.0.0.0', () => {
    console.log(`EDAH backend listening on port ${port}`);
  });
}).catch(error => {
  console.error('EDAH backend could not initialize persistent storage or administrator:', error.message);
  process.exitCode = 1;
});
