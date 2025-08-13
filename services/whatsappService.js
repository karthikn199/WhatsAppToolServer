const { Client, MessageMedia } = require("whatsapp-web.js");
const qrcode = require("qrcode");
const qrcodeTerminal = require("qrcode-terminal");
const fs = require("fs");
const path = require("path");
const axios = require("axios");

const SESSION_FILE_PATH = path.join(__dirname, "whatsapp-session.json");

class WhatsAppService {
  constructor() {
    this.client = null;
    this.sessionData = null;
    this.authenticated = false;
    this.qrCode = null;
    this.qrResolvers = [];
    this.webhookConfig = {
      url: process.env.WEBHOOK_URL || "",
      events: [],
    };
    this.initialize();
  }

  initialize() {
    try {
      this.sessionData = this.loadSession();
      this.setupClient();
    } catch (error) {
      console.error("Initialization error:", error);
    }
  }

  loadSession() {
    if (fs.existsSync(SESSION_FILE_PATH)) {
      try {
        return JSON.parse(fs.readFileSync(SESSION_FILE_PATH, "utf-8"));
      } catch (error) {
        console.error("Error reading session file:", error);
        return null;
      }
    }
    return null;
  }

  setupClient() {
    this.client = new Client({
      session: this.sessionData,
      puppeteer: {
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-accelerated-2d-canvas",
          "--no-first-run",
          "--no-zygote",
          "--single-process",
          "--disable-gpu",
        ],
        executablePath: process.env.CHROME_PATH || undefined,
      },
      webVersionCache: {
        type: "remote",
        remotePath:
          "https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html",
      },
    });

    this.setupEventHandlers();
    this.client
      .initialize()
      .catch((err) => console.error("Client init error:", err));
  }

  setupEventHandlers() {
    this.client.on("qr", (qr) => {
      console.log("🔵 QR RECEIVED");
      this.qrCode = qr;
      qrcodeTerminal.generate(qr, { small: true });

      // Resolve all pending QR requests
      this.qrResolvers.forEach((resolve) => resolve(qr));
      this.qrResolvers = [];
    });

    this.client.on("authenticated", (session) => {
      this.authenticated = true;
      this.sessionData = session;
      console.log("🟢 AUTHENTICATED");
      this.saveSession();
    });

    this.client.on("ready", () => {
      console.log("🟢 CLIENT READY");
      this.setupWebhookListeners();
    });

    this.client.on("auth_failure", (msg) => {
      console.error("🔴 AUTH FAILURE:", msg);
      this.cleanupSession();
    });

    this.client.on("disconnected", (reason) => {
      console.log("🔴 DISCONNECTED:", reason);
      this.cleanupSession();
    });
  }

  setupWebhookListeners() {
    if (!this.webhookConfig.url) return;

    this.client.on("message", async (msg) => {
      if (this.webhookConfig.events.includes("message_received")) {
        try {
          await axios.post(this.webhookConfig.url, {
            event: "message_received",
            data: {
              from: msg.from,
              body: msg.body,
              timestamp: new Date(msg.timestamp * 1000),
            },
          });
        } catch (error) {
          console.error("Webhook error:", error);
        }
      }
    });

    this.client.on("message_ack", async (msg, ack) => {
      if (this.webhookConfig.events.includes("message_status_update")) {
        try {
          await axios.post(this.webhookConfig.url, {
            event: "message_status_update",
            data: {
              messageId: msg.id.id,
              status: ack,
              timestamp: new Date(),
            },
          });
        } catch (error) {
          console.error("Webhook error:", error);
        }
      }
    });
  }

  saveSession() {
    try {
      fs.writeFileSync(SESSION_FILE_PATH, JSON.stringify(this.sessionData));
      console.log("💾 SESSION SAVED");
    } catch (error) {
      console.error("Error saving session:", error);
    }
  }

  cleanupSession() {
    try {
      if (fs.existsSync(SESSION_FILE_PATH)) {
        fs.unlinkSync(SESSION_FILE_PATH);
        console.log("🧹 SESSION CLEANED UP");
      }
      this.authenticated = false;
      this.sessionData = null;
      this.qrCode = null;
      this.qrResolvers = [];
    } catch (error) {
      console.error("Error cleaning session:", error);
    }
  }

  async getQRCode() {
    if (this.qrCode) {
      return qrcode.toDataURL(this.qrCode);
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("QR code generation timeout (30 seconds)"));
      }, 30000);

      this.qrResolvers.push((qr) => {
        clearTimeout(timeout);
        qrcode.toDataURL(qr).then(resolve).catch(reject);
      });
    });
  }

  async getStatus() {
    return {
      connected: this.authenticated,
      connecting: this.qrCode && !this.authenticated,
      phoneNumber: this.client?.info?.wid.user || null,
      platform: this.client?.info?.platform || null,
      webhookConfigured: !!this.webhookConfig.url,
    };
  }

  async sendMessage(number, message) {
    if (!this.authenticated) throw new Error("Client not authenticated");

    const chatId = number.includes("@c.us") ? number : `${number}@c.us`;
    const result = await this.client.sendMessage(chatId, message);
    return {
      success: true,
      messageId: result.id.id,
      timestamp: new Date().toISOString(),
    };
  }

  async sendFile(number, fileBuffer, filename, caption = "") {
    if (!this.authenticated) throw new Error("Client not authenticated");

    const chatId = number.includes("@c.us") ? number : `${number}@c.us`;
    const media = new MessageMedia(
      this.getMimeType(filename),
      fileBuffer.toString("base64"),
      filename
    );
    const result = await this.client.sendMessage(chatId, media, { caption });
    return {
      success: true,
      messageId: result.id.id,
      timestamp: new Date().toISOString(),
    };
  }

  async sendBulkMessages(contacts, messageTemplate) {
    if (!this.authenticated) throw new Error("Client not authenticated");

    const results = [];
    for (const contact of contacts) {
      try {
        let message = messageTemplate;
        Object.keys(contact).forEach((key) => {
          message = message.replace(
            new RegExp(`{{${key}}}`, "g"),
            contact[key]
          );
        });

        const chatId = contact.phone.includes("@c.us")
          ? contact.phone
          : `${contact.phone}@c.us`;

        await this.client.sendMessage(chatId, message);
        results.push({
          phone: contact.phone,
          status: "success",
          timestamp: new Date().toISOString(),
        });

        await new Promise((resolve) => setTimeout(resolve, 1000));
      } catch (error) {
        results.push({
          phone: contact.phone,
          status: "failed",
          error: error.message,
          timestamp: new Date().toISOString(),
        });
      }
    }
    return results;
  }

  async getChats() {
    if (!this.authenticated) throw new Error("Client not authenticated");
    const chats = await this.client.getChats();
    return chats.map((chat) => ({
      id: chat.id._serialized,
      name: chat.name,
      isGroup: chat.isGroup,
      lastMessage: chat.lastMessage?.body || "",
      timestamp: chat.timestamp,
    }));
  }

  async getUnreadMessages() {
    if (!this.authenticated) throw new Error("Client not authenticated");

    const chats = await this.client.getChats();
    const results = [];

    for (const chat of chats) {
      const messages = await chat.fetchMessages({ limit: 20 });
      const unread = messages.filter((m) => m.isUnread);
      if (unread.length > 0) {
        results.push({
          chatId: chat.id._serialized,
          chatName: chat.name,
          messages: unread.map((m) => ({
            id: m.id.id,
            body: m.body,
            from: m.from,
            timestamp: new Date(m.timestamp * 1000).toISOString(),
          })),
        });
      }
    }

    return results;
  }

  async logout() {
    if (!this.client) throw new Error("Client not initialized");
    await this.client.logout();
    this.cleanupSession();
    return { success: true };
  }

async getAllContacts() {
    if (!this.authenticated) throw new Error('Client not authenticated');
    
    try {
        const contacts = await this.client.getContacts();
        
        return contacts.map(contact => ({
            id: contact.id._serialized,
            name: contact.name || contact.pushname || 'Unknown',
            number: contact.number,
            isBusiness: contact.isBusiness,
            isEnterprise: contact.isEnterprise,
            isMyContact: contact.isMyContact,
            isUser: contact.isUser,
            isWAContact: contact.isWAContact
        }));
        
    } catch (error) {
        console.error('Error fetching contacts:', error);
        throw new Error('Failed to fetch contacts');
    }
}

  async configureWebhook(url, events) {
    if (!isValidUrl(url)) {
      throw new Error("Invalid URL format");
    }

    this.webhookConfig = {
      url,
      events: events || [],
    };

    if (this.authenticated) {
      this.setupWebhookListeners();
    }

    return {
      success: true,
      webhookUrl: url,
      subscribedEvents: events,
    };
  }

  getMimeType(filename) {
    const extension = filename.split(".").pop().toLowerCase();
    const mimeTypes = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      gif: "image/gif",
      pdf: "application/pdf",
      mp4: "video/mp4",
      mp3: "audio/mpeg",
      txt: "text/plain",
    };
    return mimeTypes[extension] || "application/octet-stream";
  }
}

function isValidUrl(string) {
  try {
    new URL(string);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = new WhatsAppService();
