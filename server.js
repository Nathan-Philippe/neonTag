const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

app.use(express.static('public'));

let games = {};
const MAP_WIDTH = 800;
const MAP_HEIGHT = 600;

function generateRoomCode() {
    return Math.random().toString(36).substring(2, 6).toUpperCase();
}

io.on('connection', (socket) => {

    // CRÉATION
    socket.on('createGame', (pseudo) => {
        const roomCode = generateRoomCode();
        socket.join(roomCode);

        games[roomCode] = { players: {}, bullets: [], status: 'waiting' };
        games[roomCode].players[socket.id] = createPlayer(pseudo);

        socket.emit('gameCreated', roomCode);
    });

    // REJOINDRE (CORRIGÉ)
    socket.on('joinGame', ({ code, pseudo }) => {
        const room = games[code];

        if (!room) {
            socket.emit('errorMsg', "Ce code n'existe pas.");
            return;
        }
        if (Object.keys(room.players).length >= 2) {
            socket.emit('errorMsg', "La partie est pleine.");
            return;
        }

        socket.join(code);
        room.players[socket.id] = createPlayer(pseudo);

        // IMPORTANT : On dit au Joueur 2 "C'est bon, retiens ce code !"
        socket.emit('joinSuccess', code);

        // On lance la partie
        room.status = 'playing';
        io.to(code).emit('gameStarted');

        for(let id in room.players) {
            io.to(id).emit('initPosition', { x: room.players[id].x, y: room.players[id].y });
        }
    });

    // GAMEPLAY
    socket.on('playerInput', ({ roomCode, data }) => {
        // Sécurité : Si pas de code, on fait rien
        if (!roomCode || !games[roomCode]) return;

        if (games[roomCode].players[socket.id]) {
            let p = games[roomCode].players[socket.id];
            p.x = data.x;
            p.y = data.y;
            p.isVisible = data.isVisible;
        }
    });

    socket.on('shoot', ({ roomCode, angle }) => {
        if (!roomCode || !games[roomCode]) return;

        let p = games[roomCode].players[socket.id];
        games[roomCode].bullets.push({
            x: p.x, y: p.y, angle: angle, speed: 12, ownerId: socket.id
        });
    });

    socket.on('updateColor', ({ roomCode, color }) => {
        if (games[roomCode] && games[roomCode].players[socket.id]) {
            games[roomCode].players[socket.id].color = color;
        }
    });

    socket.on('disconnect', () => {});
});

function createPlayer(pseudo) {
    return {
        pseudo: pseudo,
        x: Math.random() * MAP_WIDTH,
        y: Math.random() * MAP_HEIGHT,
        color: '#00ffcc',
        isVisible: false,
        kills: 0,
        deaths: 0
    };
}

// BOUCLE DU JEU
setInterval(() => {
    for (const roomCode in games) {
        const game = games[roomCode];
        if (game.status !== 'playing') continue;

        for (let i = game.bullets.length - 1; i >= 0; i--) {
            let b = game.bullets[i];
            b.x += Math.cos(b.angle) * b.speed;
            b.y += Math.sin(b.angle) * b.speed;

            if (b.x < 0 || b.x > MAP_WIDTH || b.y < 0 || b.y > MAP_HEIGHT) {
                game.bullets.splice(i, 1);
                continue;
            }

            for (let id in game.players) {
                if (id === b.ownerId) continue;
                let p = game.players[id];
                let killer = game.players[b.ownerId];
                let dist = Math.sqrt((p.x - b.x)**2 + (p.y - b.y)**2);

                if (dist < 20) {
                    p.deaths++;
                    if(killer) killer.kills++;

                    let newX = Math.random() * MAP_WIDTH;
                    let newY = Math.random() * MAP_HEIGHT;
                    p.x = newX; p.y = newY;

                    io.to(id).emit('forcedRespawn', { x: newX, y: newY });
                    // On envoie le message de kill
                    io.to(roomCode).emit('killFeed', `💀 ${killer ? killer.pseudo : '?'} a tué ${p.pseudo}`);
                    game.bullets.splice(i, 1);
                    break;
                }
            }
        }
        io.to(roomCode).emit('state', { players: game.players, bullets: game.bullets });
    }
}, 1000 / 60);

const port = process.env.PORT || 3000;
http.listen(port, () => { console.log(`Serveur port ${port}`); });