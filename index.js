const express = require('express');
const cors = require('cors');
const app = express();
const port = 5000;
require('dotenv').config();
app.use(cors());
app.use(express.json());
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');

app.get('/', (req, res) => {
  res.send('BloodConnect Server is running...')
});



const uri = process.env.MONGODB_URI;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    await client.connect();
    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

const database = client.db('blood_connect_db');
const bloodRequestCollection = database.collection('donation_requests');

//donation request related apis
app.post("/donation-requests", async (req, res) => {
  const donationRequest = {
    ...req.body,
    status: "pending",
    createdAt: new Date(),
  };

  const result = await bloodRequestCollection.insertOne(donationRequest);

  res.status(201).send({
    success: true,
    message: "Donation request created successfully",
    insertedId: result.insertedId,
  });
});

// app.get("/donation-requests", async (req, res) => {
//   const { status } = req.query;
//   const query = status ? { status } : {};
//   const donationRequests = await bloodRequestCollection.find(query).toArray();
//   res.send(donationRequests);
// });

app.get("/donation-requests", async (req, res) => {
  const result = await bloodRequestCollection
    .find({ status: "pending" })
    .toArray();

  res.send(result);
});

// details page api
app.get("/donation-requests/:id", async (req, res) => {
  const { id } = req.params;
  const donationRequest = await bloodRequestCollection.findOne({ _id: new ObjectId(id) });
  res.send(donationRequest);
});

app.patch("/donation-requests/:id/donate", async (req, res) => {
  const { id } = req.params;
  const { donorName, donorEmail, status } = req.body;

  const result = await bloodRequestCollection.updateOne(
    { _id: new ObjectId(id) },
    {
      $set: {
        status,
        donorName,
        donorEmail,
      },
    }
  );

  res.send({
    success: result.modifiedCount > 0,
  });
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`)
})
