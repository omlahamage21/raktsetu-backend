const bcrypt = require('bcryptjs');
const { promisePool } = require('../config/database');
require('dotenv').config();

async function fixAdminPassword() {
  try {
    console.log('🔐 Fixing admin password...');
    
    // Hash the password "admin123"
    const hashedPassword = await bcrypt.hash('admin123', 12);
    
    // Update admin password
    const [result] = await promisePool.execute(
      'UPDATE admins SET password = ? WHERE username = ? OR email = ?',
      [hashedPassword, 'admin', 'admin@raktsetu.in']
    );
    
    if (result.affectedRows === 0) {
      // Admin doesn't exist, create it
      console.log('➕ Admin user not found, creating new admin...');
      await promisePool.execute(
        'INSERT INTO admins (username, email, password) VALUES (?, ?, ?)',
        ['admin', 'admin@raktsetu.in', hashedPassword]
      );
      console.log('✅ Admin user created');
    } else {
      console.log('✅ Admin password updated');
    }
    
    // Verify
    const [admins] = await promisePool.execute(
      'SELECT admin_id, username, email FROM admins WHERE username = ?',
      ['admin']
    );
    
    if (admins.length > 0) {
      console.log('\n✅ Admin password fixed successfully!');
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.log('📋 Admin Credentials:');
      console.log('   Username: admin');
      console.log('   Password: admin123');
      console.log('   Email: admin@raktsetu.in');
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    }
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error fixing admin password:', error.message);
    process.exit(1);
  }
}

fixAdminPassword();

