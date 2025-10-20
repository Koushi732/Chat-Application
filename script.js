// Modern Chat App Client-Side JavaScript
// Author: [Your Name]
// Description: Handles UI and WebSocket logic for chat app.

class ChatApp {
    constructor() {
        this.ws = null;
        this.currentUser = null;
        this.currentRoom = null;
        this.isConnected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;

        this.initializeEventListeners();
    }

    initializeEventListeners() {
        // Login
        document.getElementById('username-input').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.joinChat();
            }
        });

        // Message input
        document.getElementById('message-input').addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.sendMessage();
            }
        });

        // Room creation
        document.getElementById('room-name-input').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.createRoom();
            }
        });
    }

    connectWebSocket() {
        try {
            this.ws = new WebSocket('ws://localhost:8080');

            this.ws.onopen = () => {
                console.log('Connected to server');
                this.isConnected = true;
                this.reconnectAttempts = 0;
            };

            this.ws.onmessage = (event) => {
                this.handleMessage(JSON.parse(event.data));
            };

            this.ws.onclose = () => {
                console.log('Disconnected from server');
                this.isConnected = false;
                this.attemptReconnect();
            };

            this.ws.onerror = (error) => {
                console.error('WebSocket error:', error);
                this.showNotification('Connection error. Please try again.', 'error');
            };

        } catch (error) {
            console.error('Failed to connect:', error);
            this.showNotification('Failed to connect to server', 'error');
        }
    }

    attemptReconnect() {
        if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            console.log(`Reconnection attempt ${this.reconnectAttempts}`);
            setTimeout(() => {
                this.connectWebSocket();
            }, 2000 * this.reconnectAttempts);
        } else {
            this.showNotification('Connection lost. Please refresh the page.', 'error');
        }
    }

    handleMessage(data) {
        switch (data.type) {
            case 'connection':
                console.log('Connection established');
                break;

            case 'join_success':
                this.handleJoinSuccess(data.data);
                break;

            case 'join_error':
                this.handleJoinError(data.data);
                break;

            case 'rooms_list':
                this.updateRoomsList(data.data);
                break;

            case 'users_list':
                this.updateUsersList(data.data);
                break;

            case 'room_joined':
                this.handleRoomJoined(data.data);
                break;

            case 'room_created':
                this.handleRoomCreated(data.data);
                break;

            case 'room_error':
                this.handleRoomError(data.data);
                break;

            case 'new_message':
                this.displayMessage(data.data);
                break;

            case 'user_joined':
                this.handleUserJoined(data.data);
                break;

            case 'user_left':
                this.handleUserLeft(data.data);
                break;

            case 'error':
                this.showNotification(data.data.message, 'error');
                break;

            default:
                console.log('Unknown message type:', data.type);
        }
    }

    joinChat() {
        const username = document.getElementById('username-input').value.trim();
        const errorDiv = document.getElementById('login-error');

        if (!username) {
            errorDiv.textContent = 'Please enter a username';
            return;
        }

        if (username.length > 20) {
            errorDiv.textContent = 'Username must be 20 characters or less';
            return;
        }

        if (!/^[a-zA-Z0-9_\s]+$/.test(username)) {
            errorDiv.textContent = 'Username can only contain letters, numbers, and underscores';
            return;
        }

        errorDiv.textContent = '';
        this.connectWebSocket();

        // Wait for connection then send join request
        setTimeout(() => {
            if (this.isConnected) {
                this.sendToServer('join', { username });
            }
        }, 500);
    }

    handleJoinSuccess(data) {
        this.currentUser = data.username;
        document.getElementById('current-username').textContent = data.username;
        document.getElementById('login-screen').style.display = 'none';
        document.getElementById('chat-interface').style.display = 'flex';

        this.updateRoomsList(data.rooms);
        this.showNotification(`Welcome, ${data.username}!`, 'success');
    }

    handleJoinError(data) {
        document.getElementById('login-error').textContent = data.message;
    }

    updateRoomsList(rooms) {
        const roomsList = document.getElementById('rooms-list');
        roomsList.innerHTML = '';

        rooms.forEach(room => {
            const roomElement = document.createElement('div');
            roomElement.className = 'room-item';

            // Create unread badge HTML
            const unreadBadge = room.unreadCount > 0 ? 
                `<span class="unread-count">${room.unreadCount}</span>` : '';

            roomElement.innerHTML = `
                <i class="fas fa-comments"></i>
                <span class="room-name">${room.name}</span>
                ${unreadBadge}
            `;

            roomElement.onclick = () => this.joinRoom(room.name);

            if (room.name === this.currentRoom) {
                roomElement.classList.add('active');
            }

            roomsList.appendChild(roomElement);
        });
    }

    updateUsersList(users) {
        const usersList = document.getElementById('users-list');
        usersList.innerHTML = '';

        users.forEach(user => {
            const userElement = document.createElement('div');
            userElement.className = 'user-item';
            userElement.innerHTML = `
                <i class="fas fa-circle"></i>
                <span>${user.username}</span>
                ${user.currentRoom ? `<small>(${user.currentRoom})</small>` : '<small>(Lobby)</small>'}
            `;
            usersList.appendChild(userElement);
        });
    }

    joinRoom(roomName) {
        if (roomName === this.currentRoom) return;

        this.sendToServer('join_room', { roomName });
    }

    handleRoomJoined(data) {
        this.currentRoom = data.roomName;
        document.getElementById('current-room-name').textContent = data.roomName;
        document.getElementById('message-input').disabled = false;
        document.getElementById('send-btn').disabled = false;

        // Clear messages and load room history
        const messagesContainer = document.getElementById('messages-container');
        messagesContainer.innerHTML = '';

        data.messages.forEach(message => {
            this.displayMessage(message, false);
        });

        this.scrollToBottom();

        // Mark room as read when entering
        this.sendToServer('mark_read', { roomName: data.roomName });
    }

    handleRoomCreated(data) {
        this.closeCreateRoom();
        this.showNotification(`Room "${data.roomName}" created successfully!`, 'success');
        // Auto-join the created room
        setTimeout(() => {
            this.joinRoom(data.roomName);
        }, 500);
    }

    handleRoomError(data) {
        document.getElementById('room-error').textContent = data.message;
    }

    sendMessage() {
        const input = document.getElementById('message-input');
        const message = input.value.trim();

        if (!message || !this.currentRoom) return;

        if (message.length > 500) {
            this.showNotification('Message too long (max 500 characters)', 'error');
            return;
        }

        this.sendToServer('send_message', {
            message: this.processMessageFormatting(message),
            roomName: this.currentRoom
        });

        input.value = '';
    }

    processMessageFormatting(message) {
        // Convert **text** to bold, *text* to italic
        message = message.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
        message = message.replace(/\*(.*?)\*/g, '<i>$1</i>');

        // Convert URLs to clickable links
        const urlRegex = /(https?:\/\/[^\s]+)/g;
        message = message.replace(urlRegex, '<a href="$1" target="_blank" class="link">$1</a>');

        return message;
    }

    displayMessage(message, animate = true) {
        const messagesContainer = document.getElementById('messages-container');
        const messageElement = document.createElement('div');
        messageElement.className = `message ${message.username === this.currentUser ? 'own' : ''}`;

        const time = new Date(message.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
        });

        messageElement.innerHTML = `
            <div class="message-content">
                ${message.username !== this.currentUser ? `<div class="message-header">${message.username}</div>` : ''}
                <div class="message-text">${message.message}</div>
                <div class="message-time">${time}</div>
            </div>
        `;

        if (animate) {
            messageElement.style.animation = 'slideIn 0.3s ease-out';
        }

        messagesContainer.appendChild(messageElement);
        this.scrollToBottom();

        // Auto-mark as read when receiving messages in current room
        if (message.roomName === this.currentRoom) {
            this.sendToServer('mark_read', { roomName: this.currentRoom });
        }

        // Show notification if user is not at bottom
        if (!this.isUserAtBottom() && message.username !== this.currentUser) {
            this.showNotification(`New message from ${message.username}`, 'info');
        }
    }

    handleUserJoined(data) {
        this.displaySystemMessage(`${data.username} joined the room`);
    }

    handleUserLeft(data) {
        this.displaySystemMessage(`${data.username} left the room`);
    }

    displaySystemMessage(message) {
        const messagesContainer = document.getElementById('messages-container');
        const systemMessage = document.createElement('div');
        systemMessage.className = 'system-message';
        systemMessage.textContent = message;
        messagesContainer.appendChild(systemMessage);
        this.scrollToBottom();
    }

    showCreateRoom() {
        document.getElementById('create-room-modal').style.display = 'flex';
        document.getElementById('room-name-input').focus();
    }

    closeCreateRoom() {
        document.getElementById('create-room-modal').style.display = 'none';
        document.getElementById('room-name-input').value = '';
        document.getElementById('room-error').textContent = '';
    }

    createRoom() {
        const roomName = document.getElementById('room-name-input').value.trim();
        const errorDiv = document.getElementById('room-error');

        if (!roomName) {
            errorDiv.textContent = 'Please enter a room name';
            return;
        }

        if (roomName.length > 30) {
            errorDiv.textContent = 'Room name must be 30 characters or less';
            return;
        }

        if (!/^[a-zA-Z0-9_\s]+$/.test(roomName)) {
            errorDiv.textContent = 'Room name can only contain letters, numbers, and underscores';
            return;
        }

        errorDiv.textContent = '';
        this.sendToServer('create_room', { roomName });
    }

    leaveChat() {
        if (confirm('Are you sure you want to leave the chat?')) {
            if (this.ws) {
                this.ws.close();
            }
            location.reload();
        }
    }

    formatText(format) {
        const input = document.getElementById('message-input');
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const selectedText = input.value.substring(start, end);

        if (!selectedText) return;

        let formattedText = '';
        switch (format) {
            case 'bold':
                formattedText = `**${selectedText}**`;
                break;
            case 'italic':
                formattedText = `*${selectedText}*`;
                break;
        }

        input.value = input.value.substring(0, start) + formattedText + input.value.substring(end);
        input.focus();
    }

    insertEmoji(emoji) {
        const input = document.getElementById('message-input');
        const cursorPos = input.selectionStart;
        input.value = input.value.substring(0, cursorPos) + emoji + input.value.substring(cursorPos);
        input.focus();
        input.setSelectionRange(cursorPos + emoji.length, cursorPos + emoji.length);
    }

    toggleUsersList() {
        const sidebar = document.querySelector('.sidebar');
        sidebar.style.display = sidebar.style.display === 'none' ? 'flex' : 'none';
    }

    showNotification(message, type = 'info') {
        const notification = document.getElementById('notification');
        const messageSpan = document.getElementById('notification-message');

        messageSpan.textContent = message;
        notification.className = `notification ${type}`;
        notification.style.display = 'block';

        setTimeout(() => {
            notification.style.display = 'none';
        }, 5000);
    }

    closeNotification() {
        document.getElementById('notification').style.display = 'none';
    }

    scrollToBottom() {
        const container = document.getElementById('messages-container');
        container.scrollTop = container.scrollHeight;
    }

    isUserAtBottom() {
        const container = document.getElementById('messages-container');
        return container.scrollTop >= container.scrollHeight - container.clientHeight - 50;
    }

    sendToServer(type, data) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type, data }));
        } else {
            this.showNotification('Connection lost. Trying to reconnect...', 'error');
            this.attemptReconnect();
        }
    }
}

// Global functions for HTML onclick events
let chatApp;

function joinChat() {
    if (!chatApp) {
        chatApp = new ChatApp();
    }
    chatApp.joinChat();
}

function sendMessage() {
    if (chatApp) chatApp.sendMessage();
}

function showCreateRoom() {
    if (chatApp) chatApp.showCreateRoom();
}

function closeCreateRoom() {
    if (chatApp) chatApp.closeCreateRoom();
}

function createRoom() {
    if (chatApp) chatApp.createRoom();
}

function leaveChat() {
    if (chatApp) chatApp.leaveChat();
}

function formatText(format) {
    if (chatApp) chatApp.formatText(format);
}

function insertEmoji(emoji) {
    if (chatApp) chatApp.insertEmoji(emoji);
}

function toggleUsersList() {
    if (chatApp) chatApp.toggleUsersList();
}

function closeNotification() {
    if (chatApp) chatApp.closeNotification();
}

// Initialize app when page loads
document.addEventListener('DOMContentLoaded', () => {
    console.log('Chat application initialized');
});