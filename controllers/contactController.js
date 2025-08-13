const pool = require("../config/database");

const xlsx = require("xlsx");

// Create a new contact
exports.createContact = async (req, res) => {
  try {
    const { full_name, phone_number, email, tags } = req.body;

    const connection = await pool.getConnection();
    const [result] = await connection.query(
      "INSERT INTO contacts (full_name, phone_number, email, tags) VALUES (?, ?, ?, ?)",
      [full_name, phone_number, email, tags]
    );
    connection.release();

    res.status(201).json({
      id: result.insertId,
      full_name,
      phone_number,
      email,
      tags,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to create contact" });
  }
};

// Get all contacts
exports.getAllContacts = async (req, res) => {
  try {
    const connection = await pool.getConnection();
    const [rows] = await connection.query("SELECT * FROM contacts");
    connection.release();

    res.json(rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to fetch contacts" });
  }
};

// Get a single contact by ID
exports.getContactById = async (req, res) => {
  try {
    const { id } = req.params;

    const connection = await pool.getConnection();
    const [rows] = await connection.query(
      "SELECT * FROM contacts WHERE id = ?",
      [id]
    );
    connection.release();

    if (rows.length === 0) {
      return res.status(404).json({ error: "Contact not found" });
    }

    res.json(rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to fetch contact" });
  }
};


// Get by tags
exports.getContactByTag = async (req, res) => {
  try {
    const { tags } = req.params;

    const connection = await pool.getConnection();
    const [rows] = await connection.query(
      "SELECT * FROM contacts WHERE tags = ?",
      [id]
    );
    connection.release();

    if (rows.length === 0) {
      return res.status(404).json({ error: "Contact not found" });
    }

    res.json(rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to fetch contact" });
  }
};

// Update a contact
exports.updateContact = async (req, res) => {
  try {
    const { id } = req.params;
    const { full_name, phone_number, email, tags } = req.body;

    const connection = await pool.getConnection();
    const [result] = await connection.query(
      "UPDATE contacts SET full_name = ?, phone_number = ?, email = ?, tags = ? WHERE id = ?",
      [full_name, phone_number, email, tags, id]
    );
    connection.release();

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Contact not found" });
    }

    res.json({
      id,
      full_name,
      phone_number,
      email,
      tags,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to update contact" });
  }
};

// Delete a contact
exports.deleteContact = async (req, res) => {
  try {
    const { id } = req.params;

    const connection = await pool.getConnection();
    const [result] = await connection.query(
      "DELETE FROM contacts WHERE id = ?",
      [id]
    );
    connection.release();

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Contact not found" });
    }

    res.status(204).end();
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to delete contact" });
  }
};

exports.bulkUploadContacts = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    // Parse the uploaded file
    const workbook = xlsx.read(req.file.buffer, { type: "buffer" });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const jsonData = xlsx.utils.sheet_to_json(worksheet);

    // Validate data structure
    if (jsonData.length === 0) {
      return res.status(400).json({ error: "Uploaded file is empty" });
    }

    const requiredFields = ["Name", "Phone"];
    const missingFields = requiredFields.filter(
      (field) => !jsonData[0].hasOwnProperty(field)
    );

    if (missingFields.length > 0) {
      return res.status(400).json({
        error: `Missing required columns: ${missingFields.join(", ")}`,
      });
    }

    // Format data for database
    const contactsToInsert = jsonData.map((row) => ({
      full_name: row.Name || "",
      phone_number: row.Phone || "",
      email: row.Email || "",
      tags: row.Tags ? row.Tags.toString() : "",
    }));

    // Get database connection
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // 1. First check for existing contacts
      const phoneNumbers = contactsToInsert.map((c) => c.phone_number);
      const [existingContacts] = await connection.query(
        "SELECT phone_number FROM contacts WHERE phone_number IN (?)",
        [phoneNumbers]
      );

      const existingPhones = new Set(
        existingContacts.map((c) => c.phone_number)
      );
      const duplicates = contactsToInsert.filter((c) =>
        existingPhones.has(c.phone_number)
      );

      if (duplicates.length > 0) {
        await connection.rollback();
        connection.release();
        return res.status(409).json({
          error: "Duplicate contacts found",
          duplicates: duplicates.map((d) => ({
            name: d.full_name,
            phone: d.phone_number,
            existing: true,
          })),
          count: duplicates.length,
          message: `${duplicates.length} contacts already exist in the system`,
        });
      }

      // 2. Insert only non-duplicate contacts
      const batchSize = 100;
      for (let i = 0; i < contactsToInsert.length; i += batchSize) {
        const batch = contactsToInsert.slice(i, i + batchSize);
        const placeholders = batch.map(() => "(?, ?, ?, ?)").join(",");
        const values = batch.flatMap((contact) => [
          contact.full_name,
          contact.phone_number,
          contact.email,
          contact.tags,
        ]);

        await connection.query(
          `INSERT INTO contacts (full_name, phone_number, email, tags) 
           VALUES ${placeholders}`,
          values
        );
      }

      await connection.commit();
      connection.release();

      res.status(201).json({
        success: true,
        message: `${contactsToInsert.length} contacts uploaded successfully`,
        count: contactsToInsert.length,
        duplicates: 0,
      });
    } catch (dbError) {
      await connection.rollback();
      connection.release();

      // Handle duplicate key error (if you have a UNIQUE constraint on phone_number)
      if (dbError.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
          error: "Duplicate contacts detected by database",
          message: "Some contacts already exist in the system",
        });
      }

      console.error("Database error:", dbError);
      res.status(500).json({
        error: "Failed to save contacts to database",
        details: dbError.message,
      });
    }
  } catch (error) {
    console.error("Upload error:", error);
    res.status(500).json({
      error: error.message || "Failed to process uploaded file",
    });
  }
};
