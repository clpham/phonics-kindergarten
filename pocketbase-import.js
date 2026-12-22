import PocketBase from "pocketbase";
import fs from "fs";

const pbUrl =
  process.env.PB_URL ||
  process.env.VITE_POCKETBASE_URL ||
  process.env.REACT_APP_POCKETBASE_URL ||
  "http://127.0.0.1:8090";
const adminEmail = process.env.PB_ADMIN_EMAIL;
const adminPassword = process.env.PB_ADMIN_PASSWORD;

if (!adminEmail || !adminPassword) {
  console.error("Missing PocketBase admin credentials.");
  console.error("Usage: PB_URL=<url> PB_ADMIN_EMAIL=<email> PB_ADMIN_PASSWORD=<password> node pocketbase-import.js");
  process.exit(1);
}

const pb = new PocketBase(pbUrl);

async function importData() {
  try {
    // 1. Authenticate as admin to bypass client creation rules
    await pb.admins.authWithPassword(adminEmail, adminPassword);
    console.log("Admin authenticated successfully.");

    // 2. Load the JSON file
    const rawData = fs.readFileSync("flashcards.json");
    const cards = JSON.parse(rawData);

    console.log(`Starting import of ${cards.length} flashcards...`);

    // 3. Loop through and create each record
    for (const card of cards) {
      // Destructure to remove the 'id' field so PocketBase auto-generates its own 15-character IDs
      const { id, ...recordData } = card;

      await pb.collection("phonics_flashcards").create(recordData);
      console.log(`Imported: ${recordData.word}`);
    }

    console.log("✅ All flashcards imported successfully!");
  } catch (error) {
    console.error("Error during import:", error.message);
    if (error.response) {
      console.error("Details:", error.response.data);
    }
  }
}

importData();
