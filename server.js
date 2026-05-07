const express = require("express");
const cors = require("cors");
const { CosmosClient } = require("@azure/cosmos");

const app = express();

app.use(cors());
app.use(express.json());

const client = new CosmosClient({
  endpoint: process.env.COSMOS_ENDPOINT,
  key: process.env.COSMOS_KEY
});

const database = client.database(process.env.COSMOS_DATABASE);
const container = database.container(process.env.COSMOS_CONTAINER);

app.get("/", (req, res) => {
  res.send("PhotoVault API is running");
});

app.post("/savePhoto", async (req, res) => {
  try {
    console.log("Request body:", req.body);

    const data = req.body;

    const newItem = {
      id: data.id || "photo-" + Date.now(),
      userId: data.userId || "demo-user",
      uploadedBy: data.uploadedBy || data.ownerName || "demo-user",
      ...data,
      uploadedAt: new Date().toISOString()
    };

    const result = await container.items.create(newItem);

    console.log("Saved successfully:", result.resource);

    res.status(201).json({
      success: true,
      data: result.resource
    });

  } catch (err) {
    console.error("SAVE ERROR:", err);
    res.status(500).json({
      success: false,
      error: err.message,
      details: err.toString()
    });
  }
});

app.get("/getPhotos", async (req, res) => {
  try {
    const { resources } = await container.items
      .query("SELECT * FROM c ORDER BY c.uploadedAt DESC")
      .fetchAll();

    res.json({
      success: true,
      data: resources
    });

  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`PhotoVault API running on port ${PORT}`);
});