const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
app.use(cors());

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

let waitingUser = null;
let activePairs = {};
let userNames = new Map();
let connectedSockets = new Set(); // Track all connected sockets

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);
  connectedSockets.add(socket.id);
  
  // Emit updated count to ALL clients
  io.emit("active_users", { count: connectedSockets.size });
  console.log("Active users:", connectedSockets.size);

  socket.on("set_name", (data) => {
    const userName = data.name.trim();
    console.log('User set name:', socket.id, userName);
    userNames.set(socket.id, userName);
    
    if (waitingUser && waitingUser !== socket.id) {
      const partnerId = waitingUser;
      activePairs[socket.id] = partnerId;
      activePairs[partnerId] = socket.id;

      const currentUserName = userNames.get(socket.id);
      const partnerUserName = userNames.get(partnerId);

      io.to(socket.id).emit("partner_found", { 
        partnerId: partnerId,
        partnerName: partnerUserName 
      });
      io.to(partnerId).emit("partner_found", { 
        partnerId: socket.id,
        partnerName: currentUserName 
      });

      console.log(`Paired ${currentUserName} (${socket.id}) with ${partnerUserName} (${partnerId})`);
      waitingUser = null;
    } else {
      if (waitingUser !== socket.id) {
        waitingUser = socket.id;
      }
      socket.emit("waiting");
      console.log(`User ${userName} is waiting for partner`);
    }
  });

  socket.on("send_message", (data) => {
    const partnerId = activePairs[socket.id];
    if (partnerId) {
      const senderName = userNames.get(socket.id) || socket.id;
      io.to(partnerId).emit("receive_message", {
        message: data.message,
        senderId: senderName,
        time: new Date().toLocaleTimeString(),
      });
    }
  });

  socket.on("send_image", (data) => {
    const partnerId = activePairs[socket.id];
    if (partnerId) {
      const senderName = userNames.get(socket.id) || socket.id;
      io.to(partnerId).emit("receive_image", {
        image: data.image,
        senderId: senderName,
        time: new Date().toLocaleTimeString(),
      });
    }
  });

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
    
    // Remove from connected sockets
    connectedSockets.delete(socket.id);
    
    // Emit updated count to ALL remaining clients
    io.emit("active_users", { count: connectedSockets.size });
    console.log("Active users after disconnect:", connectedSockets.size);
    
    const partnerId = activePairs[socket.id];

    if (partnerId) {
      io.to(partnerId).emit("partner_disconnected");
      delete activePairs[partnerId];
    }

    delete activePairs[socket.id];
    userNames.delete(socket.id);

    if (waitingUser === socket.id) {
      waitingUser = null;
    }
  });

  socket.on("disconnect_partner", () => {
    const partnerId = activePairs[socket.id];
    if (partnerId) {
      io.to(partnerId).emit("partner_disconnected");
      delete activePairs[partnerId];
      delete activePairs[socket.id];
      
      waitingUser = socket.id;
      socket.emit("waiting");
    }
  });
});


// app.use(express.static(path.join(__dirname, "../ui/build")));
// app.get("*", (req, res) => {
//   res.sendFile(path.join(__dirname, "../ui/build", "index.html"));
// });

server.listen(4000, () => {
  console.log("Server running at http://localhost:4000");
});