const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

// Try multiple connection configurations
const getDBConfigs = () => {
  const baseConfig = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    multipleStatements: true
  };

  // Try configurations in order: from env, empty password, common passwords
  const configs = [];
  
  // First try with password from env
  if (process.env.DB_PASSWORD || process.env.DB_PASS) {
    configs.push({ ...baseConfig, password: process.env.DB_PASSWORD || process.env.DB_PASS });
  }
  
  // Try with empty password
  configs.push({ ...baseConfig, password: '' });
  
  // Try with common passwords (for development)
  const commonPasswords = ['root', 'admin', 'password', 'raktsetu'];
  for (const pwd of commonPasswords) {
    configs.push({ ...baseConfig, password: pwd });
  }
  
  return configs;
};

const DB_NAME = process.env.DB_NAME || 'raktsetu';
const SQL_FILE = path.join(__dirname, '../../database/raktsetu.sql');

async function createAdminUser() {
  let connection;
  
  try {
    // Try different connection configurations
    console.log('🔌 Connecting to MySQL server...');
    const configs = getDBConfigs();
    let connected = false;
    
    for (const config of configs) {
      try {
        connection = await mysql.createConnection(config);
        await connection.query('SELECT 1');
        console.log('✅ Connected to MySQL server');
        console.log(`📝 Using user: ${config.user}, host: ${config.host}`);
        connected = true;
        break;
      } catch (err) {
        if (connection) {
          await connection.end();
          connection = null;
        }
        // Try next configuration
        continue;
      }
    }
    
    if (!connected) {
      throw new Error('Could not connect to MySQL with any configuration. Please check your MySQL credentials.');
    }

    if (!connection) {
      throw new Error('Database connection is null');
    }

    // Create database if it doesn't exist
    console.log(`📦 Creating database '${DB_NAME}' if it doesn't exist...`);
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\``);
    console.log(`✅ Database '${DB_NAME}' is ready`);

    // Use the database
    await connection.query(`USE \`${DB_NAME}\``);

    // Read and execute SQL file
    if (fs.existsSync(SQL_FILE)) {
      console.log('📄 Reading database schema file...');
      const sql = fs.readFileSync(SQL_FILE, 'utf8');
      
      // Split by semicolons but preserve multi-statement blocks
      const statements = sql
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0 && !s.startsWith('--'));
      
      console.log('🔨 Setting up database schema...');
      for (const statement of statements) {
        if (statement.trim()) {
          try {
            await connection.query(statement);
          } catch (err) {
            // Ignore errors for DROP TABLE IF EXISTS when tables don't exist
            if (!err.message.includes("doesn't exist")) {
              console.warn(`⚠️  Warning: ${err.message}`);
            }
          }
        }
      }
      console.log('✅ Database schema setup complete');
    } else {
      console.log('⚠️  SQL file not found, creating tables manually...');
      await createTables(connection);
    }

    // Hash password "admin123" (as per README)
    console.log('🔐 Hashing admin password...');
    const adminPassword = 'admin123'; // Default password as per README
    const hashedPassword = await bcrypt.hash(adminPassword, 12);
    console.log('✅ Password hashed');

    // Check if admin user exists
    console.log('👤 Checking for existing admin user...');
    const [admins] = await connection.query(
      'SELECT * FROM admins WHERE username = ? OR email = ?',
      ['admin', 'admin@raktsetu.in']
    );

    if (admins.length > 0) {
      // Update existing admin password
      console.log('🔄 Updating existing admin user password...');
      await connection.query(
        'UPDATE admins SET password = ?, email = ? WHERE username = ?',
        [hashedPassword, 'admin@raktsetu.in', 'admin']
      );
      console.log('✅ Admin password updated');
    } else {
      // Create new admin user
      console.log('➕ Creating new admin user...');
      await connection.query(
        'INSERT INTO admins (username, email, password) VALUES (?, ?, ?)',
        ['admin', 'admin@raktsetu.in', hashedPassword]
      );
      console.log('✅ Admin user created');
    }

    // Verify admin user
    const [verifyAdmins] = await connection.query(
      'SELECT admin_id, username, email FROM admins WHERE username = ?',
      ['admin']
    );

    if (verifyAdmins.length > 0) {
      console.log('\n✅ Admin user setup complete!');
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.log('📋 Admin Credentials:');
      console.log('   Username: admin');
      console.log('   Password: admin123');
      console.log('   Email: admin@raktsetu.in');
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    }

    await connection.end();
    console.log('✅ Database connection closed');
    
  } catch (error) {
    if (connection) {
      await connection.end();
    }
    console.error('❌ Error setting up admin:', error.message);
    console.error('\n💡 Troubleshooting:');
    console.error('   1. Make sure MySQL is installed and running');
    console.error('   2. Check your database credentials in backend/.env');
    console.error('   3. Ensure MySQL server is accessible');
    process.exit(1);
  }
}

async function createTables(connection) {
  const createTablesSQL = `
    CREATE TABLE IF NOT EXISTS admins (
      admin_id INT PRIMARY KEY AUTO_INCREMENT,
      username VARCHAR(50) UNIQUE NOT NULL,
      email VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL,
      last_login_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS donors (
      donor_id INT PRIMARY KEY AUTO_INCREMENT,
      name VARCHAR(100) NOT NULL,
      age INT NOT NULL,
      gender ENUM('Male', 'Female', 'Other') NOT NULL,
      blood_group ENUM('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') NOT NULL,
      contact VARCHAR(15) UNIQUE NOT NULL,
      email VARCHAR(120) UNIQUE NOT NULL,
      address TEXT,
      city VARCHAR(80),
      state VARCHAR(80),
      last_donation_date DATE,
      password VARCHAR(255) NOT NULL,
      is_active BOOLEAN DEFAULT TRUE,
      last_login_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS patients (
      patient_id INT PRIMARY KEY AUTO_INCREMENT,
      name VARCHAR(100) NOT NULL,
      contact VARCHAR(15) UNIQUE NOT NULL,
      email VARCHAR(120) UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL,
      address TEXT,
      city VARCHAR(80),
      state VARCHAR(80),
      last_login_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS stock (
      blood_group ENUM('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') PRIMARY KEY,
      units_available INT DEFAULT 0,
      last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS hospitals (
      id INT PRIMARY KEY AUTO_INCREMENT,
      name VARCHAR(150) NOT NULL,
      city VARCHAR(80),
      state VARCHAR(80),
      address VARCHAR(255),
      email VARCHAR(120) UNIQUE NOT NULL,
      phone VARCHAR(20) UNIQUE NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS requests (
      request_id INT PRIMARY KEY AUTO_INCREMENT,
      patient_id INT NOT NULL,
      blood_group ENUM('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') NOT NULL,
      quantity INT NOT NULL,
      hospital_name VARCHAR(200) NOT NULL,
      urgency ENUM('Low', 'Medium', 'High', 'Emergency') DEFAULT 'Medium',
      status ENUM('Pending', 'Approved', 'Rejected', 'Completed') DEFAULT 'Pending',
      reason TEXT,
      request_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hospital_requests (
      id INT PRIMARY KEY AUTO_INCREMENT,
      hospital_id INT NOT NULL,
      blood_group ENUM('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') NOT NULL,
      units INT NOT NULL,
      status ENUM('Pending', 'Approved', 'Rejected', 'Fulfilled') DEFAULT 'Pending',
      needed_by DATE NULL,
      notes TEXT,
      admin_notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      decision_at DATETIME NULL,
      FOREIGN KEY (hospital_id) REFERENCES hospitals(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS donation_history (
      donation_id INT PRIMARY KEY AUTO_INCREMENT,
      donor_id INT NOT NULL,
      donation_date DATE NOT NULL,
      location VARCHAR(200),
      notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (donor_id) REFERENCES donors(donor_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS admin_otps (
      otp_id INT PRIMARY KEY AUTO_INCREMENT,
      admin_id INT NOT NULL,
      otp_hash VARCHAR(255) NOT NULL,
      expires_at DATETIME NOT NULL,
      used BOOLEAN DEFAULT FALSE,
      used_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (admin_id) REFERENCES admins(admin_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS camps (
      id INT PRIMARY KEY AUTO_INCREMENT,
      camp_name VARCHAR(200) NOT NULL,
      date DATE NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      location VARCHAR(200) NOT NULL,
      organizer VARCHAR(150) NOT NULL,
      description TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INT PRIMARY KEY AUTO_INCREMENT,
      recipient_type ENUM('patient', 'hospital', 'admin') NOT NULL,
      recipient_id INT NOT NULL,
      title VARCHAR(150) NOT NULL,
      message TEXT NOT NULL,
      metadata JSON NULL,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `;

  const statements = createTablesSQL.split(';').filter(s => s.trim());
  for (const statement of statements) {
    if (statement.trim()) {
      try {
        await connection.query(statement);
      } catch (err) {
        console.warn(`⚠️  Warning: ${err.message}`);
      }
    }
  }

  // Initialize stock if empty
  const [stock] = await connection.query('SELECT COUNT(*) as count FROM stock');
  if (stock[0].count === 0) {
    await connection.query(`
      INSERT INTO stock (blood_group, units_available) VALUES 
      ('A+', 50), ('A-', 30), ('B+', 45), ('B-', 25),
      ('AB+', 20), ('AB-', 15), ('O+', 60), ('O-', 35)
    `);
  }
}

// Run the setup
if (require.main === module) {
  createAdminUser().catch(console.error);
}

module.exports = { createAdminUser };

