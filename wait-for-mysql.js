// Wait for MySQL to be ready
const mysql = require('mysql2/promise');

const waitForMySQL = async (maxAttempts = 30) => {
  const config = {
    host: process.env.DB_HOST || 'mysql',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || process.env.DB_PASS || 'root',
    connectionLimit: 1
  };

  console.log('🔌 Waiting for MySQL to be ready...');
  console.log(`   Host: ${config.host}:${config.port}`);
  console.log(`   User: ${config.user}`);

  for (let i = 0; i < maxAttempts; i++) {
    try {
      const connection = await mysql.createConnection(config);
      await connection.query('SELECT 1');
      await connection.end();
      console.log('✅ MySQL is ready!');
      return true;
    } catch (error) {
      if (i < maxAttempts - 1) {
        console.log(`⏳ MySQL is unavailable - attempt ${i + 1}/${maxAttempts}... (${error.message})`);
        await new Promise(resolve => setTimeout(resolve, 2000));
      } else {
        console.error('❌ MySQL connection failed after all attempts:', error.message);
        return false;
      }
    }
  }
  return false;
};

if (require.main === module) {
  waitForMySQL().then(success => {
    process.exit(success ? 0 : 1);
  });
}

module.exports = waitForMySQL;

