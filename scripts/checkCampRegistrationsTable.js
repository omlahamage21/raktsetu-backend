const { promisePool } = require('../config/database');
require('dotenv').config();

async function checkAndCreateTable() {
  try {
    console.log('🔍 Checking camp_registrations table...');

    // Check if table exists
    const [tables] = await promisePool.execute(
      `SELECT TABLE_NAME 
       FROM INFORMATION_SCHEMA.TABLES 
       WHERE TABLE_SCHEMA = DATABASE() 
       AND TABLE_NAME = 'camp_registrations'`
    );

    if (tables.length === 0) {
      console.log('❌ Table not found. Creating camp_registrations table...');
      
      // Create the table
      await promisePool.execute(`
        CREATE TABLE camp_registrations (
          id INT PRIMARY KEY AUTO_INCREMENT,
          camp_id INT NOT NULL,
          donor_id INT NOT NULL,
          slot_time TIME NOT NULL,
          status ENUM('Registered', 'Confirmed', 'Cancelled', 'Completed') DEFAULT 'Registered',
          registered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (camp_id) REFERENCES camps(id) ON DELETE CASCADE,
          FOREIGN KEY (donor_id) REFERENCES donors(donor_id) ON DELETE CASCADE,
          UNIQUE KEY unique_donor_camp (camp_id, donor_id)
        )
      `);
      
      console.log('✅ camp_registrations table created successfully!');
    } else {
      console.log('✅ camp_registrations table already exists');
    }

    // Check if max_slots column exists in camps table
    const [columns] = await promisePool.execute(
      `SELECT COLUMN_NAME 
       FROM INFORMATION_SCHEMA.COLUMNS 
       WHERE TABLE_SCHEMA = DATABASE() 
       AND TABLE_NAME = 'camps' 
       AND COLUMN_NAME = 'max_slots'`
    );

    if (columns.length === 0) {
      console.log('❌ max_slots column not found. Adding to camps table...');
      
      await promisePool.execute(`
        ALTER TABLE camps ADD COLUMN max_slots INT DEFAULT 50
      `);
      
      console.log('✅ max_slots column added successfully!');
    } else {
      console.log('✅ max_slots column already exists');
    }

    console.log('\n✅ Database check completed!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('Full error:', error);
    process.exit(1);
  }
}

checkAndCreateTable();

