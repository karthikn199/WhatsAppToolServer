// initDb.js
const pool = require('./db');

async function initializeDatabase() {
  try {
    // Create stats table if not exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_stats (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sent INT DEFAULT 0,
        failed INT DEFAULT 0,
        pending INT DEFAULT 0,
        last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // Create messages table if not exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_messages (
        id INT AUTO_INCREMENT PRIMARY KEY,
        message_type ENUM('text', 'file') NOT NULL,
        recipient VARCHAR(20) NOT NULL,
        content TEXT,
        status ENUM('success', 'failed') NOT NULL,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (timestamp)
      )
    `);

    // Initialize stats record if not exists
    const [rows] = await pool.query('SELECT * FROM whatsapp_stats LIMIT 1');
    if (rows.length === 0) {
      await pool.query('INSERT INTO whatsapp_stats (sent, failed, pending) VALUES (0, 0, 0)');
    }

    console.log('Database initialized successfully');
  } catch (error) {
    console.error('Error initializing database:', error);
  } finally {
    process.exit();
  }
}

initializeDatabase();