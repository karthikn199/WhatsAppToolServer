const express = require('express');
const router = express.Router();
const whatsappController = require('../controllers/whatsapp');


// WhatsApp Message Routes
router.post('/send', whatsappController.sendMessage);
router.post('/send-bulk', whatsappController.sendBulk);
router.post('/send-media', whatsappController.sendMedia);


module.exports = router;