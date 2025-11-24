const mysql = require('mysql2');
require('dotenv').config();

const DEFAULT_DB = 'raktsetu';

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || process.env.DB_PASS || '',
  database: process.env.DB_NAME || DEFAULT_DB,
  port: Number(process.env.DB_PORT || 3306),
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  queueLimit: 0,
  enableKeepAlive: true
};

console.info('[DB CONFIG]', {
  host: dbConfig.host,
  user: dbConfig.user,
  database: dbConfig.database,
  port: dbConfig.port
});

const pool = mysql.createPool(dbConfig);

pool.getConnection((err, connection) => {
  if (err) {
    console.warn('⚠️  Initial database connection failed:', err.message);
    console.warn('⚠️  Server will continue without database connection');
  } else if (connection) {
    connection.release();
  }
});

pool.on('error', (err) => {
  console.error('❌ MySQL pool error:', err);
});

const promisePool = pool.promise();

const getConnection = () => promisePool.getConnection();

const testConnection = async () => {
  try {
    await promisePool.query('SELECT 1');
    console.log('✅ Database connected successfully');
    return true;
  } catch (error) {
    console.error('❌ Database connection failed:', error.message);
    return false;
  }
};

module.exports = {
  pool,
  promisePool,
  testConnection,
  getConnection
};