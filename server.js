const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
require('dotenv').config();

const envConfig = require('./config/environment');

function logEnvironmentStatus() {
  const { required, warnings, financialDataPolicy } = envConfig.validateEnvironment();
  warnings.forEach((w) => console.warn(`⚠️  ${w}`));
  required.forEach((r) => console.error(`❌ ${r}`));
  console.log(
    `📌 Financial data policy: mock fallback ${financialDataPolicy.allowMockFallback ? 'allowed' : 'disabled'} (NODE_ENV=${financialDataPolicy.nodeEnv})`
  );
}

// Import routes
const analysisRoutes = require('./routes/analysis');
const companyRoutes = require('./routes/company');
const reportRoutes = require('./routes/report');

const app = express();
const PORT = process.env.PORT || 3001;

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:"],
      scriptSrc: ["'self'"]
    }
  }
}));

// Trust proxy for rate limiting (needed for proper IP detection)
app.set('trust proxy', 1);

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use('/api/', limiter);

// CORS configuration
app.use(cors({
  origin: process.env.NODE_ENV === 'production' 
    ? ['https://your-domain.com'] 
    : ['http://localhost:3000', 'http://localhost:3001'],
  credentials: true
}));

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Serve static files from React build
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, 'frontend/build')));
}

// API Routes
app.use('/api/analysis', analysisRoutes);
app.use('/api/company', companyRoutes);
app.use('/api/report', reportRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development'
  });
});

// Dev: this server is API-only at port 3001 — avoid confusing "Cannot GET /" in the browser
if (process.env.NODE_ENV !== 'production') {
  app.get('/', (req, res) => {
    res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Financial Risk Analyzer — API</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; line-height: 1.5; color: #1e293b;">
<h1 style="font-size: 1.25rem;">Financial Risk Analyzer</h1>
<p>This URL is the <strong>API</strong> in development (<code>localhost:3001</code>). There is no web UI here.</p>
<p><a href="/api/health">Open <code>/api/health</code></a></p>
<p>To use the app, start the React dev server and open <a href="http://localhost:3000">http://localhost:3000</a> — e.g. run <code>npm run dev:full</code> from the project root, or <code>cd frontend && npm start</code>.</p>
</body></html>`);
  });
}

// Serve React app for any other routes (in production)
if (process.env.NODE_ENV === 'production') {
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'frontend/build', 'index.html'));
  });
}

// Global error handler
app.use((err, req, res, next) => {
  console.error('Error:', err);
  
  // Don't expose error details in production
  const message = process.env.NODE_ENV === 'production' 
    ? 'Internal server error' 
    : err.message;
    
  res.status(err.status || 500).json({
    error: message,
    timestamp: new Date().toISOString()
  });
});

// 404 handler for API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({ 
    error: 'API endpoint not found',
    path: req.path 
  });
});

// For Vercel deployment, export the app; for local development, start server
if (process.env.VERCEL) {
  logEnvironmentStatus();
}
if (process.env.VERCEL || require.main !== module) {
  module.exports = app;
} else {
  // Local development server
  app.listen(PORT, () => {
    console.log(`🚀 Financial Risk Analyzer server running on port ${PORT}`);
    console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🔗 API: http://localhost:${PORT}/api`);
    logEnvironmentStatus();
  });
}