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
let connectedSockets = new Set();

function tryToPairUsers() {
  // If there's a waiting user and they're still connected, try to find them a partner
  if (waitingUser && io.sockets.sockets.has(waitingUser)) {
    console.log(`User ${userNames.get(waitingUser)} (${waitingUser}) is still waiting for partner`);
  } else {
    // Clean up invalid waiting user
    waitingUser = null;
  }
}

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
    
    // Clean up any invalid waiting user
    if (waitingUser && !io.sockets.sockets.has(waitingUser)) {
      waitingUser = null;
    }
    
    if (waitingUser && waitingUser !== socket.id && io.sockets.sockets.has(waitingUser)) {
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
    if (partnerId && io.sockets.sockets.has(partnerId)) {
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
    if (partnerId && io.sockets.sockets.has(partnerId)) {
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

    if (partnerId && io.sockets.sockets.has(partnerId)) {
      io.to(partnerId).emit("partner_disconnected");
      delete activePairs[partnerId];
      
      // Put the partner back in waiting state
      waitingUser = partnerId;
      io.to(partnerId).emit("waiting");
      console.log(`Partner ${userNames.get(partnerId)} (${partnerId}) put back in waiting state`);
    }

    delete activePairs[socket.id];
    userNames.delete(socket.id);

    if (waitingUser === socket.id) {
      waitingUser = null;
    }
  });

  socket.on("disconnect_partner", () => {
    const partnerId = activePairs[socket.id];
    if (partnerId && io.sockets.sockets.has(partnerId)) {
      io.to(partnerId).emit("partner_disconnected");
      delete activePairs[partnerId];
      delete activePairs[socket.id];
      
      // Put both users back in waiting state
      waitingUser = socket.id;
      socket.emit("waiting");
      
      waitingUser = partnerId;
      io.to(partnerId).emit("waiting");
      
      console.log(`Both users disconnected from each other and put in waiting state`);
    } else {
      // If no partner or partner already disconnected, just set current user as waiting
      waitingUser = socket.id;
      socket.emit("waiting");
    }
  });
});

server.listen(4000, () => {
  console.log("Server running at http://localhost:4000");
});