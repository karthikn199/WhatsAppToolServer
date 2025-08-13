const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const path = require("path");

// Import your routes
// const authRoutes = require("./routes/auth");
const contactRoutes = require("./routes/contactRoutes");
const whatsappRoutes = require("./routes/whatsappRoutes");

// Initialize Express app
const app = express();
app.use(bodyParser.json({ limit: "10mb" }));
app.use(bodyParser.urlencoded({ extended: true, limit: "10mb" }));
app.use(cors());

// Initialize WhatsApp service (this will automatically initialize the client)
require("./services/whatsappService");

// Your existing routes
// app.use("/api/auth", authRoutes);
app.use("/api/contacts", contactRoutes);

// WhatsApp routes
app.use("/api/whatsapp", whatsappRoutes);

// Start the server
const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log("Scan the QR code when it appears to authenticate WhatsApp");
});
