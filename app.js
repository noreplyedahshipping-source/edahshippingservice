const path = require('node:path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const authRoutes = require('./routes/auth.routes');
const shipmentRoutes = require('./routes/shipments.routes');
const batchRoutes = require('./routes/batches.routes');
const routeRoutes = require('./routes/routes.routes');
const parcelRoutes = require('./routes/parcels.routes');
const dataRoutes = require('./routes/data.routes');
const walletRoutes = require('./routes/wallet.routes');
const pushRoutes = require('./routes/push.routes');
const createPaystackRouter = require('./routes/paystack.routes');
const analyticsRoutes = require('./routes/analytics.routes');
const supportRoutes = require('./routes/support.routes');
const kycRoutes = require('./routes/kyc.routes');
const integrationsRoutes = require('./routes/integrations.routes');
const { seedDefaultAdmin } = require('./services/seedAdmin');
const { firestoreEnabled, flushStoreWrites } = require('./services/jsonStore');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();
const appContentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "font-src 'self' data: https:",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "img-src 'self' data: blob: https:",
  "manifest-src 'self'",
  "media-src 'self' data: blob: https:",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://unpkg.com https://www.gstatic.com",
  "script-src-attr 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://unpkg.com",
  "connect-src 'self' https://api.openadmindata.org https://photon.komoot.io https://unpkg.com https://tessdata.projectnaptha.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseinstallations.googleapis.com https://www.googleapis.com",
  "worker-src 'self' blob: https://unpkg.com"
].join('; ');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      imgSrc: ["'self'", 'data:', 'blob:', 'https:']
    }
  }
}));
app.use(cors({
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true,
  credentials: true
}));
app.use(express.json({
  limit: '5mb',
  verify(req, res, buffer) {
    if (req.originalUrl.split('?')[0] === '/api/paystack/webhook') req.rawBody = Buffer.from(buffer);
  }
}));
app.use(express.urlencoded({ extended: true }));

if (firestoreEnabled) {
  app.use((req, res, next) => {
    const originalEnd = res.end.bind(res);
    let endScheduled = false;
    res.end = (...args) => {
      if (endScheduled) return res;
      endScheduled = true;
      flushStoreWrites().then(() => originalEnd(...args)).catch(error => {
        console.error('Request changes could not be saved to Firestore:', error.message);
        if (res.headersSent) return originalEnd(...args);
        res.statusCode = 503;
        res.removeHeader('Content-Length');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        originalEnd(JSON.stringify({ error:'The backend could not save this change. Please try again.' }));
      });
      return res;
    };
    next();
  });
}

app.use((req, res, next) => {
  seedDefaultAdmin().then(() => next(), next);
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'edah-core-server', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/parcels', parcelRoutes);
app.use('/api/data', dataRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/push', pushRoutes);
const paystackRouter = createPaystackRouter();
app.use('/api/paystack', paystackRouter);
app.startBackgroundWorkers = () => paystackRouter.startPaymentStatusWorker();
app.use('/api/analytics', analyticsRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/kyc', kycRoutes);
app.use('/api/integrations', integrationsRoutes);
app.use('/api/shipments', shipmentRoutes);
app.use('/api/batches', batchRoutes);
app.use('/api/routes', routeRoutes);

if (String(process.env.NODE_ENV || '').toLowerCase() !== 'production') {
  const publicRoot = path.resolve(__dirname, '../../firebase-public');
  app.get('/', (req, res, next) => {
    res.setHeader('Content-Security-Policy', appContentSecurityPolicy);
    res.sendFile(path.join(publicRoot, 'index.html'), error => { if (error) next(error); });
  });
  app.get('/app.html', (req, res, next) => {
    res.setHeader('Content-Security-Policy', appContentSecurityPolicy);
    res.sendFile(path.join(publicRoot, 'app.html'), error => { if (error) next(error); });
  });
  app.get('/payment.html', (req, res, next) => {
    res.setHeader('Content-Security-Policy', appContentSecurityPolicy);
    res.sendFile(path.join(publicRoot, 'payment.html'), error => { if (error) next(error); });
  });
  app.use(express.static(publicRoot));
}
app.use(notFound);
app.use(errorHandler);

module.exports = app;
