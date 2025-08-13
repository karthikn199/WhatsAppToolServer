const express = require("express");
const router = express.Router();
const whatsappService = require("../services/whatsappService");
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });
const pool = require('../config/database'); // Import the MySQL connection pool

// Helper function to update statistics
async function updateStats(success) {
  const column = success ? 'sent' : 'failed';
  try {
    await pool.query(
      `UPDATE whatsapp_stats 
       SET ${column} = ${column} + 1, 
           pending = GREATEST(0, pending - 1),
           last_updated = NOW()`
    );
  } catch (error) {
    console.error('Error updating stats:', error);
  }
}

// Helper function to add message to history
async function addToHistory(message) {
  try {
    await pool.query(
      `INSERT INTO whatsapp_messages 
       (message_type, recipient, content, status) 
       VALUES (?, ?, ?, ?)`,
      [message.type, message.recipient, message.content, message.status]
    );
  } catch (error) {
    console.error('Error saving message history:', error);
  }
}

// Middleware to track sent messages
function trackMessage(req, res, next) {
  const originalSend = res.send;
  res.send = async function(data) {
    try {
      const body = typeof data === 'string' ? JSON.parse(data) : data;
      const isSuccess = body.success;
      
      // Update stats
      await updateStats(isSuccess);
      
      // Add to history
      await addToHistory({
        type: req.file ? 'file' : 'text',
        recipient: req.body.number || (req.body.contacts && req.body.contacts[0]?.phone) || 'unknown',
        content: req.body.message || req.body.messageTemplate || req.body.caption || 'File sent',
        status: isSuccess ? 'success' : 'failed'
      });
    } catch (e) {
      console.error('Error tracking message:', e);
    }
    
    originalSend.apply(res, arguments);
  };
  next();
}

// Connection Management
router.get('/connection-status', async (req, res) => {
    try {
        const status = await whatsappService.getStatus();
        let qr = null;
        
        if (!status.connected && !status.connecting) {
            qr = await whatsappService.getQRCode();
        }

        res.json({
            ...status,
            qrCode: qr
        });
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to get connection status" 
        });
    }
});

router.get('/contacts', async (req, res) => {
    try {
        let contacts = await whatsappService.getAllContacts();
        
        // Optional query parameters for filtering
        if (req.query.search) {
            const searchTerm = req.query.search.toLowerCase();
            contacts = contacts.filter(contact => 
                contact.name.toLowerCase().includes(searchTerm) || 
                contact.number.includes(searchTerm)
)}
        
        if (req.query.isBusiness) {
            contacts = contacts.filter(contact => contact.isBusiness)
        }
        
        res.json({
            success: true,
            data: contacts,
            count: contacts.length
        });
    } catch (error) {
        res.status(500).json({ 
            success: false,
            error: error.message,
            details: "Failed to fetch contacts" 
        });
    }
});

router.get('/qr-code', async (req, res) => {
    try {
        const status = await whatsappService.getStatus();
        
        if (status.connected) {
            return res.status(400).json({ error: "Already connected" });
        }
        
        if (!status.connecting) {
            return res.status(400).json({ error: "Not in connecting state" });
        }
        
        const qr = await whatsappService.getQRCode();
        res.json({ qrCode: qr });
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to get QR code" 
        });
    }
});

router.post('/disconnect', async (req, res) => {
    try {
        const result = await whatsappService.logout();
        res.json(result);
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to disconnect" 
        });
    }
});

// Messaging Endpoints with Tracking
router.post("/send", trackMessage, async (req, res) => {
    try {
        const { number, message } = req.body;
        const result = await whatsappService.sendMessage(number, message);
        res.json(result);
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to send message" 
        });
    }
});

router.post("/send-bulk", trackMessage, async (req, res) => {
    try {
        const { contacts, messageTemplate } = req.body;
        const result = await whatsappService.sendBulkMessages(contacts, messageTemplate);
        res.json(result);
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to send bulk messages" 
        });
    }
});

router.post('/send-file', upload.single('file'), trackMessage, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "No file uploaded" });
        }

        const { number, caption } = req.body;
        const result = await whatsappService.sendFile(
            number,
            req.file.buffer,
            req.file.originalname,
            caption
        );
        
        res.json(result);
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to send file" 
        });
    }
});

// Chat Management
router.get('/chats', async (req, res) => {
    try {
        const chats = await whatsappService.getChats();
        res.json(chats);
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to fetch chats" 
        });
    }
});

router.get('/unread', async (req, res) => {
    try {
        const messages = await whatsappService.getUnreadMessages();
        res.json(messages);
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to fetch unread messages" 
        });
    }
});

// Webhook Configuration
router.post('/webhook', async (req, res) => {
    try {
        const { url, events } = req.body;
        const result = await whatsappService.configureWebhook(url, events);
        res.json(result);
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to configure webhook" 
        });
    }
});

router.get('/webhook', async (req, res) => {
    try {
        const status = await whatsappService.getStatus();
        res.json({
            webhookUrl: status.webhookConfigured ? whatsappService.webhookConfig.url : '',
            subscribedEvents: whatsappService.webhookConfig.events
        });
    } catch (error) {
        res.status(500).json({ 
            error: error.message,
            details: "Failed to get webhook config" 
        });
    }
});

// Message Statistics Endpoints
router.get('/message-stats', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM whatsapp_stats LIMIT 1');
    res.json({
      success: true,
      data: rows[0] || {
        sent: 0,
        failed: 0,
        pending: 0,
        last_updated: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Error getting message stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get message statistics'
    });
  }
});

router.get('/recent-messages', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT * FROM whatsapp_messages 
       ORDER BY timestamp DESC 
       LIMIT 50`
    );
    
    res.json({
      success: true,
      data: rows.map(row => ({
        id: row.id,
        type: row.message_type,
        recipient: row.recipient,
        content: row.content,
        status: row.status,
        timestamp: row.timestamp.toISOString()
      }))
    });
  } catch (error) {
    console.error('Error getting recent messages:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get recent messages'
    });
  }
});

module.exports = router;