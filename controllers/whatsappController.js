const whatsappService = require("../services/whatsappService");

const sendMessage = async (req, res) => {
    try {
        const { number, message } = req.body;
        if (!number || !message) {
            return res.status(400).json({ error: "Number and message are required" });
        }

        await whatsappService.sendMessage(number, message);
        res.json({ success: true });
    } catch (error) {
        console.error("Error:", error);
        res.status(500).json({ error: error.message });
    }
};

const sendBulkMessages = async (req, res) => {
    try {
        const { contacts, messageTemplate } = req.body;
        if (!contacts || !messageTemplate) {
            return res.status(400).json({ error: "Contacts and message template are required" });
        }

        const results = await whatsappService.sendBulkMessages(contacts, messageTemplate);
        res.json({ success: true, results });
    } catch (error) {
        console.error("Error:", error);
        res.status(500).json({ error: error.message });
    }
};

module.exports = {
    sendMessage,
    sendBulkMessages
};