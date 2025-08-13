const express = require("express");
const router = express.Router();
const contactController = require("../controllers/contactController");

const multer = require("multer");
const xlsx = require("xlsx");

// Contact routes
router.post("/", contactController.createContact);
router.get("/", contactController.getAllContacts);
router.get("/:id", contactController.getContactById);
router.get("/:tags", contactController.getContactByTag);
router.put("/:id", contactController.updateContact);
router.delete("/:id", contactController.deleteContact);

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    if (
      file.mimetype === "text/csv" ||
      file.mimetype === "application/vnd.ms-excel" ||
      file.mimetype ===
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ) {
      cb(null, true);
    } else {
      cb(
        new Error("Invalid file type. Only Excel and CSV files are allowed."),
        false
      );
    }
  },
});

// Add this new route to your existing contactRoutes
router.post(
  "/bulk-upload",
  upload.single("file"),
  contactController.bulkUploadContacts
);

module.exports = router;
