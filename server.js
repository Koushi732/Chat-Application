// Modern Chat App Server
// Author: [Your Name]
// Description: Node.js WebSocket server for real-time chat rooms.

const WebSocket = require('ws');
const http = require('http');
const url = require('url');

// Create HTTP server and WebSocket server
const server = http.createServer();
const wss = new WebSocket.Server({ server });

// Data structures to manage users, rooms, and unread messages
const users = new Map(); // userId -> {ws, username, currentRoom, lastReadMessages}
const rooms = new Map(); // roomName -> Set of userIds
const roomMessages = new Map(); // roomName -> Array of messages
const userUnreadCounts = new Map(); // userId -> Map(roomName -> unreadCount)

// Default rooms
const defaultRooms = ['General', 'Random', 'Tech Talk'];
defaultRooms.forEach(roomName => {
    rooms.set(roomName, new Set());
    roomMessages.set(roomName, []);
});

// Utility functions
function generateUserId() {
    return Math.random().toString(36).substr(2, 9);
}

function isValidUsername(username) {
    return username && 
           username.trim().length > 0 && 
           username.trim().length <= 20 &&
           /^[a-zA-Z0-9_\s]+$/.test(username.trim());
}

function isValidRoomName(roomName) {
    return roomName && 
           roomName.trim().length > 0 && 
           roomName.trim().length <= 30 &&
           /^[a-zA-Z0-9_\s]+$/.test(roomName.trim());
}

function isUsernameUnique(username) {
    for (let user of users.values()) {
        if (user.username.toLowerCase() === username.toLowerCase()) {
            return false;
        }
    }
    return true;
}

function formatMessage(type, data) {
    return JSON.stringify({
        type,
        data,
        timestamp: new Date().toISOString()
    });
}

function broadcastToRoom(roomName, message, excludeUserId = null) {
    const roomUsers = rooms.get(roomName);
    if (roomUsers) {
        roomUsers.forEach(userId => {
            if (userId !== excludeUserId) {
                const user = users.get(userId);
                if (user && user.ws.readyState === WebSocket.OPEN) {
                    user.ws.send(message);
                }
            }
        });
    }
}

function broadcastUsersList() {
    const usersList = Array.from(users.values()).map(user => ({
        username: user.username,
        currentRoom: user.currentRoom
    }));

    const message = formatMessage('users_list', usersList);
    users.forEach(user => {
        if (user.ws.readyState === WebSocket.OPEN) {
            user.ws.send(message);
        }
    });
}

function getUnreadCount(userId, roomName) {
    const userUnreads = userUnreadCounts.get(userId);
    return userUnreads ? (userUnreads.get(roomName) || 0) : 0;
}

function getRoomsListForUser(userId) {
    return Array.from(rooms.keys()).map(roomName => ({
        name: roomName,
        unreadCount: getUnreadCount(userId, roomName)
    }));
}

function broadcastRoomsListToUser(userId) {
    const user = users.get(userId);
    if (user && user.ws.readyState === WebSocket.OPEN) {
        const roomsList = getRoomsListForUser(userId);
        user.ws.send(formatMessage('rooms_list', roomsList));
    }
}

function broadcastRoomsListToAllUsers() {
    users.forEach((user, userId) => {
        broadcastRoomsListToUser(userId);
    });
}

function incrementUnreadCount(userId, roomName) {
    if (!userUnreadCounts.has(userId)) {
        userUnreadCounts.set(userId, new Map());
    }

    const userUnreads = userUnreadCounts.get(userId);
    const currentCount = userUnreads.get(roomName) || 0;
    userUnreads.set(roomName, currentCount + 1);
}

function markRoomAsRead(userId, roomName) {
    if (userUnreadCounts.has(userId)) {
        userUnreadCounts.get(userId).set(roomName, 0);
    }
}

// WebSocket connection handling
wss.on('connection', (ws, request) => {
    const userId = generateUserId();
    console.log(`New connection: ${userId}`);

    ws.on('message', (message) => {
        try {
            const { type, data } = JSON.parse(message);

            switch (type) {
                case 'join':
                    handleJoin(ws, userId, data);
                    break;

                case 'join_room':
                    handleJoinRoom(userId, data);
                    break;

                case 'leave_room':
                    handleLeaveRoom(userId, data);
                    break;

                case 'send_message':
                    handleSendMessage(userId, data);
                    break;

                case 'create_room':
                    handleCreateRoom(userId, data);
                    break;

                case 'mark_read':
                    handleMarkRead(userId, data);
                    break;

                default:
                    console.log('Unknown message type:', type);
            }
        } catch (error) {
            console.error('Error parsing message:', error);
            ws.send(formatMessage('error', { message: 'Invalid message format' }));
        }
    });

    ws.on('close', () => {
        handleDisconnect(userId);
    });

    ws.on('error', (error) => {
        console.error('WebSocket error:', error);
        handleDisconnect(userId);
    });

    // Send initial data
    ws.send(formatMessage('connection', { userId }));
});

function handleJoin(ws, userId, data) {
    const { username } = data;

    if (!isValidUsername(username)) {
        ws.send(formatMessage('join_error', { 
            message: 'Invalid username. Use 1-20 characters, letters, numbers, and underscores only.' 
        }));
        return;
    }

    if (!isUsernameUnique(username.trim())) {
        ws.send(formatMessage('join_error', { 
            message: 'Username already taken. Please choose a different one.' 
        }));
        return;
    }

    // Add user
    users.set(userId, {
        ws,
        username: username.trim(),
        currentRoom: null,
        lastReadMessages: new Map()
    });

    // Initialize unread counts for all existing rooms
    userUnreadCounts.set(userId, new Map());
    rooms.forEach((_, roomName) => {
        userUnreadCounts.get(userId).set(roomName, 0);
    });

    // Send success response with unread counts
    ws.send(formatMessage('join_success', {
        username: username.trim(),
        rooms: getRoomsListForUser(userId)
    }));

    // Broadcast updated users list
    broadcastUsersList();

    console.log(`User ${username} joined (${userId})`);
}

function handleJoinRoom(userId, data) {
    const { roomName } = data;
    const user = users.get(userId);

    if (!user) return;

    if (!rooms.has(roomName)) {
        user.ws.send(formatMessage('error', { message: 'Room does not exist' }));
        return;
    }

    // Leave current room if any
    if (user.currentRoom) {
        handleLeaveRoom(userId, { roomName: user.currentRoom });
    }

    // Join new room
    user.currentRoom = roomName;
    rooms.get(roomName).add(userId);

    // Mark room as read when joining
    markRoomAsRead(userId, roomName);

    // Send room history
    const messages = roomMessages.get(roomName) || [];
    user.ws.send(formatMessage('room_joined', {
        roomName,
        messages: messages.slice(-50) // Send last 50 messages
    }));

    // Notify room about new user
    broadcastToRoom(roomName, formatMessage('user_joined', {
        username: user.username,
        roomName
    }), userId);

    // Update lists
    broadcastUsersList();
    broadcastRoomsListToUser(userId);

    console.log(`${user.username} joined room ${roomName}`);
}

function handleLeaveRoom(userId, data) {
    const { roomName } = data;
    const user = users.get(userId);

    if (!user || user.currentRoom !== roomName) return;

    // Remove from room
    rooms.get(roomName).delete(userId);
    user.currentRoom = null;

    // Notify room about user leaving
    broadcastToRoom(roomName, formatMessage('user_left', {
        username: user.username,
        roomName
    }));

    // Update lists
    broadcastUsersList();

    console.log(`${user.username} left room ${roomName}`);
}

// --- Rate limiting: allow max 3 messages/sec per user ---
const userMessageTimestamps = new Map();

function handleSendMessage(userId, data) {
    const { message, roomName } = data;
    const user = users.get(userId);

    // Rate limiting
    const now = Date.now();
    if (!userMessageTimestamps.has(userId)) userMessageTimestamps.set(userId, []);
    const timestamps = userMessageTimestamps.get(userId);
    // Remove timestamps older than 1 second
    while (timestamps.length && now - timestamps[0] > 1000) timestamps.shift();
    if (timestamps.length >= 3) {
        user.ws.send(formatMessage('error', { message: 'You are sending messages too quickly. Please slow down.' }));
        return;
    }
    timestamps.push(now);

    if (!user || user.currentRoom !== roomName) {
        user.ws.send(formatMessage('error', { message: 'Not in this room' }));
        return;
    }

    if (!message || message.trim().length === 0) {
        user.ws.send(formatMessage('error', { message: 'Message cannot be empty' }));
        return;
    }

    if (message.trim().length > 500) {
        user.ws.send(formatMessage('error', { message: 'Message too long (max 500 characters)' }));
        return;
    }

    // Create message object
    const messageObj = {
        id: generateUserId(),
        username: user.username,
        message: message.trim(),
        timestamp: new Date().toISOString(),
        roomName
    };

    // Store message
    if (!roomMessages.has(roomName)) {
        roomMessages.set(roomName, []);
    }
    roomMessages.get(roomName).push(messageObj);

    // Keep only last 1000 messages per room
    if (roomMessages.get(roomName).length > 1000) {
        roomMessages.get(roomName).shift();
    }

    // Increment unread count for all users not currently in this room
    const roomUsers = rooms.get(roomName);
    users.forEach((otherUser, otherUserId) => {
        if (otherUserId !== userId && otherUser.currentRoom !== roomName) {
            incrementUnreadCount(otherUserId, roomName);
        }
    });

    // Broadcast message to room
    broadcastToRoom(roomName, formatMessage('new_message', messageObj));

    // Update rooms list for all users (to show new unread counts)
    broadcastRoomsListToAllUsers();

    console.log(`${user.username} in ${roomName}: ${message.substring(0, 50)}... `);
}

function handleMarkRead(userId, data) {
    const { roomName } = data;
    markRoomAsRead(userId, roomName);
    broadcastRoomsListToUser(userId);
}

function handleCreateRoom(userId, data) {
    const { roomName } = data;
    const user = users.get(userId);

    if (!user) return;

    if (!isValidRoomName(roomName)) {
        user.ws.send(formatMessage('room_error', { 
            message: 'Invalid room name. Use 1-30 characters, letters, numbers, and underscores only.' 
        }));
        return;
    }

    if (rooms.has(roomName.trim())) {
        user.ws.send(formatMessage('room_error', { 
            message: 'Room already exists' 
        }));
        return;
    }

    // Create room
    const trimmedName = roomName.trim();
    rooms.set(trimmedName, new Set());
    roomMessages.set(trimmedName, []);

    // Initialize unread count for this room for all users
    users.forEach((_, otherUserId) => {
        if (userUnreadCounts.has(otherUserId)) {
            userUnreadCounts.get(otherUserId).set(trimmedName, 0);
        }
    });

    // Send success response
    user.ws.send(formatMessage('room_created', { roomName: trimmedName }));

    // Broadcast updated rooms list to all users
    broadcastRoomsListToAllUsers();

    console.log(`Room "${trimmedName}" created by ${user.username}`);
}

function handleDisconnect(userId) {
    const user = users.get(userId);
    if (!user) return;

    console.log(`User ${user.username} disconnected (${userId})`);

    // Leave current room
    if (user.currentRoom) {
        handleLeaveRoom(userId, { roomName: user.currentRoom });
    }

    // Remove user and their unread counts
    users.delete(userId);
    userUnreadCounts.delete(userId);

    // Update lists
    broadcastUsersList();

    console.log(`Cleaned up data for ${user.username}`);
}

// Start server
const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
    console.log(`Chat server running on port ${PORT}`);
    console.log(`WebSocket server ready for connections`);
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\nShutting down server...');
    wss.clients.forEach(ws => {
        ws.close();
    });
    server.close(() => {
        console.log('Server closed');
        process.exit(0);
    });
});