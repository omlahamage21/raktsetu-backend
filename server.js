const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
require('dotenv').config();

const { testConnection } = require('./config/database');
const { authLimiter, apiLimiter } = require('./middleware/rateLimiter');

// Import routes
const authRoutes = require('./routes/auth');
const notificationRoutes = require('./routes/notifications');
const adminRoutes = require('./routes/admin');
const donorRoutes = require('./routes/donor');
const patientRoutes = require('./routes/patient');
const bloodBankRoutes = require('./routes/bloodBank');
const userRoutes = require('./routes/userRoutes');
const campRoutes = require('./routes/camps');
const hospitalRoutes = require('./routes/hospitals');
const statsRoutes = require('./routes/stats');
const publicRoutes = require('./routes/public');

const app = express();
const PORT = process.env.PORT || 5000;
const MAX_PORT_RETRIES = Number(process.env.PORT_RETRIES || 5);

const validateRuntimeEnv = () => {
  const requiredVars = ['JWT_SECRET'];
  const recommendedVars = [
    'DB_HOST',
    'DB_USER',
    'DB_NAME',
    'CORS_ORIGIN',
    'SMTP_USER',
    'SMTP_PASS'
  ];

  const missingRequired = requiredVars.filter((key) => !(process.env[key] || '').trim());
  const missingRecommended = recommendedVars.filter((key) => !(process.env[key] || '').trim());

  if (missingRequired.length > 0) {
    throw new Error(`Missing required environment variables: ${missingRequired.join(', ')}`);
  }

  if (missingRecommended.length > 0) {
    console.warn(
      `⚠️  Missing recommended environment variables: ${missingRecommended.join(', ')}`
    );
  }
};

const listenOnAvailablePort = (preferredPort, retries = MAX_PORT_RETRIES) =>
  new Promise((resolve, reject) => {
    const tryPort = (port, remainingRetries) => {
      const server = app.listen(port, () => resolve({ server, port }));
      server.once('error', (error) => {
        if (error.code === 'EADDRINUSE' && remainingRetries > 0) {
          console.warn(`⚠️  Port ${port} is in use. Trying port ${port + 1}...`);
          return tryPort(port + 1, remainingRetries - 1);
        }
        return reject(error);
      });
    };

    tryPort(Number(preferredPort), retries);
  });

const ensureOtpTables = async () => {
  // Minimal runtime safety: create new OTP table if it doesn't exist.
  // (Existing projects often ship without migrations.)
  try {
    await testConnection();
    await require('./config/database').promisePool.execute(`
      CREATE TABLE IF NOT EXISTS registration_otps (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        role ENUM('donor','patient','blood_bank') NOT NULL,
        otp_hash VARCHAR(255) NOT NULL,
        expires_at DATETIME NOT NULL,
        used TINYINT(1) NOT NULL DEFAULT 0,
        used_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_email_role_created (email, role, created_at),
        INDEX idx_expires_used (expires_at, used)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
  } catch (e) {
    console.warn('⚠️  Unable to ensure OTP tables:', e.message);
  }
};

// Security middleware
app.use(helmet({
  contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false
}));

// Rate limiting
app.use('/api/', apiLimiter);
app.use('/api/auth', authLimiter);

// CORS configuration
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    // allow same-origin / curl / server-to-server
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true
}));

// Logging middleware
app.use(morgan('combined'));

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'RaktSetu API is running',
    timestamp: new Date().toISOString()
  });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/donor', donorRoutes);
app.use('/api/patient', patientRoutes);
app.use('/api/blood-bank', bloodBankRoutes);
app.use('/api/user', userRoutes);
app.use('/api/camps', campRoutes);
app.use('/api/hospitals', hospitalRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/notifications', notificationRoutes);

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found'
  });
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Error:', error);
  if (error && String(error.message).includes('Not allowed by CORS')) {
    return res.status(403).json({
      success: false,
      message: 'CORS blocked: origin not allowed'
    });
  }
  res.status(500).json({
    success: false,
    message: 'Internal server error'
  });
});

// Start server
const startServer = async () => {
  try {
    validateRuntimeEnv();

    // Test database connection (optional)
    const isConnected = await testConnection();
    
    if (!isConnected) {
      console.warn('⚠️  Database connection not available. Server will start but database features may not work.');
    }
    if (isConnected) {
      await ensureOtpTables();
    }

    const { port } = await listenOnAvailablePort(PORT);
    console.log(`🚀 RaktSetu API server running on port ${port}`);
    console.log(`📊 Health check: http://localhost:${port}/health`);
    console.log(`🔗 API Base URL: http://localhost:${port}/api`);
    if (Number(port) !== Number(PORT)) {
      console.warn(`⚠️  Preferred port ${PORT} was busy; switched to ${port}`);
    }
    if (!isConnected) {
      console.warn('⚠️  Note: Running without database connection');
    }

  } catch (error) {
    console.error('❌ Server startup error:', error);
    process.exit(1);
  }
};

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  console.error('❌ Unhandled Promise Rejection:', err);
  process.exit(1);
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('❌ Uncaught Exception:', err);
  process.exit(1);
});

startServer(); 