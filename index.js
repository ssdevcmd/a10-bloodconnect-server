const express = require('express');
const cors = require('cors');
const app = express();
const port = 5000;
require('dotenv').config();
app.use(cors());
app.use(express.json());
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const Stripe = require("stripe");
const { createRemoteJWKSet, jwtVerify } = require('jose-cjs');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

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

const JWKS = createRemoteJWKSet(
  new URL(`${process.env.BETTER_AUTH_URL}/api/auth/jwks`)
);

// verify token middleware
const verifyToken = async (req, res, next) => {
  const authHeader = req?.headers?.authorization;
  if (!authHeader) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  const token = authHeader.split(" ")[1];
  if (!token) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  console.log(token);

  try {
    const { payload } = await jwtVerify(token, JWKS)
    console.log(payload);
    req.user = payload;
    next()
  } catch (error) {
    return res.status(403).json({ message: 'Forbidden' });
  }

};

// verifyAdmin middleware
const verifyAdmin = (req, res, next) => {
  if (req.user.role !== "admin") {
    return res.status(403).send({
      message: "Forbidden Access",
    });
  }

  next();
};


// async function run() {
//   try {
//     // Connect the client to the server	(optional starting in v4.7)
//     await client.connect();
// Send a ping to confirm a successful connection
// await client.db("admin").command({ ping: 1 });
// console.log("Pinged your deployment. You successfully connected to MongoDB!");
//   } finally {
//     // Ensures that the client will close when you finish/error
//     // await client.close();
//   }
// }
// run().catch(console.dir);

client.connect(() => {
  console.log('connecting to MongoDB');
}).catch(console.dir)

const database = client.db('blood_connect_db');
const bloodRequestCollection = database.collection('donation_requests');
const usersCollection = database.collection('user');
const fundingCollection = database.collection('funding_requests');


//donation request related apis
app.post("/donation-requests", verifyToken, async (req, res) => {
  const donationRequest = {
    ...req.body,
    status: "pending",
    createdAt: new Date(),
  };

  const result = await bloodRequestCollection.insertOne(donationRequest);

  res.status(201).send({
    success: true,
    insertedId: result.insertedId,
  });
});


// details page api
app.get("/donation-requests/:id", verifyToken, async (req, res) => {
  const { id } = req.params;
  const donationRequest = await bloodRequestCollection.findOne({ _id: new ObjectId(id) });
  res.send(donationRequest);
});

// edit-request api
app.patch("/donation-requests/:id", verifyToken, async (req, res) => {
  const { id } = req.params;

  const updatedDoc = {
    $set: {
      recipientName: req.body.recipientName,
      bloodGroup: req.body.bloodGroup,
      district: req.body.district,
      upazila: req.body.upazila,
      hospitalName: req.body.hospitalName,
      address: req.body.address,
      date: req.body.date,
      time: req.body.time,
      reason: req.body.reason,
    },
  };

  const result = await bloodRequestCollection.updateOne(
    { _id: new ObjectId(id) },
    updatedDoc
  );

  res.send({
    success: true,
    modifiedCount: result.modifiedCount,
  });
});

app.patch("/donation-requests/:id/donate", verifyToken, async (req, res) => {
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

//
app.patch("/donation-requests/:id/status", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const result = await bloodRequestCollection.updateOne(
      { _id: new ObjectId(id) },
      {
        $set: { status },
      }
    );

    res.send({
      success: result.modifiedCount > 0,
    });
  } catch (error) {
    console.error(error);
    res.status(500).send({
      success: false,
      message: "Failed to update status",
    });
  }
});

// Get logged-in user's requests & filter by status with pagination
app.get("/my-donation-requests", verifyToken, async (req, res) => {
  const { email, status = "all", page = 1, limit = 10 } = req.query;

  const query = {
    requesterEmail: req.user.email,
  };

  if (status !== "all") {
    query.status = status;
  }

  const currentPage = parseInt(page);
  const pageSize = parseInt(limit);

  const total = await bloodRequestCollection.countDocuments(query);

  const requests = await bloodRequestCollection
    .find(query)
    .sort({ createdAt: -1 })
    .skip((currentPage - 1) * pageSize)
    .limit(pageSize)
    .toArray();

  res.send({
    requests,
    total,
    currentPage,
    totalPages: Math.ceil(total / pageSize),
  });
});

// delete donation request
app.delete("/donation-requests/:id", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

    const query = {
      _id: new ObjectId(id),
      requesterEmail: req.user.email,
    };

    const result = await bloodRequestCollection.deleteOne(query);

    if (result.deletedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Donation request not found",
      });
    }

    res.send({
      success: true,
      message: "Donation request deleted successfully",
    });
  } catch (error) {
    console.error(error);

    res.status(500).send({
      success: false,
      message: "Failed to delete donation request",
    });
  }
});

//dashboard statistics api
app.get("/dashboard-stats", async (req, res) => {
  try {
    const totalRequests = await bloodRequestCollection.countDocuments();

    const totalDonors = await usersCollection.countDocuments({
      role: "donor",
    });

    const funding = await fundingCollection.find().toArray();

    const totalFunding = funding.reduce(
      (sum, item) => sum + Number(item.amount),
      0
    );

    res.send({
      totalRequests,
      totalDonors,
      totalFunding,
    });
  } catch (error) {
    console.log(error);

    res.status(500).send({
      message: "Failed to load dashboard stats",
    });
  }
});



//get all donation requests with status filter
app.get("/donation-requests", async (req, res) => {
  const { page = 1, limit = 9 } = req.query;
  const { status } = req.query;

  const query = {};

  if (status && status !== "all") {
    query.status = status;
  }
  
  const currentPage = parseInt(page);
  const pageSize = parseInt(limit);

  const total = await bloodRequestCollection.countDocuments(query);

  const result = await bloodRequestCollection
    .find(query)
    .sort({ createdAt: -1 })
    .skip((currentPage - 1) * pageSize)
    .limit(pageSize)
    .toArray();

  res.send({
    requests: result,
    total,
    currentPage,
    totalPages: Math.ceil(total / pageSize),
  });
});


// user's api
// create a new user
app.post("/user", async (req, res) => {
  try {
    const user = req.body;

    const result = await usersCollection.insertOne(user);

    res.status(201).send(result);
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: "Failed to save user." });
  }
});

// 1. get all users data with status filter
app.get("/user", verifyToken, verifyAdmin, async (req, res) => {
  const { status = "all" } = req.query;

  const query = {};

  if (status === "active") {
    query.banned = false;
  }

  if (status === "blocked") {
    query.banned = true;
  }

  const users = await usersCollection
    .find(query)
    .sort({ createdAt: -1 })
    .toArray();

  res.send(users);
});

// 2. block, unblock user
app.patch("/user/:id/status", verifyToken, verifyAdmin, async (req, res) => {
  const { id } = req.params;
  const { banned } = req.body;

  const result = await usersCollection.updateOne(
    { _id: new ObjectId(id) },
    {
      $set: {
        banned,
      },
    }
  );

  res.send({
    success: result.modifiedCount > 0,
  });
});

//

app.get("/user/profile", verifyToken, async (req, res) => {
  const user = await usersCollection.findOne({
    email: req.user.email,
  });

  res.send(user);
});

app.patch("/user/profile", verifyToken, async (req, res) => {
  const email = req.user.email;

  const { name, bloodGroup, district, upazila } = req.body;

  const result = await usersCollection.updateOne(
    { email },
    {
      $set: {
        name,
        bloodGroup,
        district,
        upazila,
      },
    }
  );

  console.log("Email:", email);
  console.log(result);

  res.send(result);
});

// 3.update users role
app.patch("/user/:id/role", verifyToken, verifyAdmin, async (req, res) => {
  const { id } = req.params;
  const { role } = req.body;

  const result = await usersCollection.updateOne(
    { _id: new ObjectId(id) },
    {
      $set: {
        role,
      },
    }
  );

  res.send({
    success: result.modifiedCount > 0,
  });
});

// search api for donors
app.get("/search", async (req, res) => {
  const { bloodGroup, district, upazila } = req.query;

  const query = {
    bloodGroup,
    district,
    upazila,
    status: "active",
  };

  const result = await usersCollection.find(query).toArray();

  res.send(result);
});

//funding request related apis
// create a new funding request
app.post("/fundings", async (req, res) => {
  try {
    const funding = req.body;

    funding.createdAt = new Date();

    const result = await fundingCollection.insertOne(funding);

    res.status(201).send(result);
  } catch (error) {
    res.status(500).send({ message: "Failed to save funding." });
  }
});

// get all funding requests
app.get("/fundings", verifyToken, async (req, res) => {
  const result = await fundingCollection
    .find()
    .sort({ createdAt: -1 })
    .limit(6)
    .toArray();

  res.send(result);
});

app.get("/statistics", verifyToken, async (req, res) => {

  const totalDonors = await fundingCollection.countDocuments();

  const result = await fundingCollection
    .aggregate([
      {
        $group: {
          _id: null,
          totalFunding: {
            $sum: "$amount"
          }
        }
      }
    ])
    .toArray();


  res.send({
    totalDonors,
    totalFunding: result[0]?.totalFunding || 0,
  });

});

// payments data
app.post("/payments/verify", verifyToken, async (req, res) => {
  try {
    const { sessionId } = req.body;

    // Retrieve the Stripe Checkout Session
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    console.log("Metadata:", session.metadata);

    const funding = {
      name: session.metadata.name,
      email: session.metadata.email,
      image: session.metadata.image,
      role: session.metadata.role,
      amount: session.amount_total / 100,
      transactionId: session.id,
      createdAt: new Date(),
    };

    const result = await fundingCollection.insertOne(funding);

    res.send(result);
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: "Payment verification failed." });
  }
});


app.listen(port, () => {
  console.log(`Server running on port ${port}`)
})

module.exports = app;
