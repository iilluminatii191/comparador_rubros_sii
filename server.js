const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const app = express();
const server = http.createServer(app);
const io = socketIO(server);

// Hacer io global para que esté disponible en el script de puppeteer
global.io = io;

// Middlewares
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Configurar Multer para manejo de archivos
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadsDir = path.join(__dirname, 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const ext = path.extname(file.originalname);
    cb(null, `upload_${timestamp}${ext}`);
  }
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.csv' || ext === '.xlsx' || ext === '.xls') {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos CSV o Excel'));
    }
  }
});

// Variable para almacenar el proceso actual
let currentProcess = null;
let currentFilePath = null;

// Endpoint para subir archivo
app.post('/api/upload', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ningún archivo' });
    }

    currentFilePath = req.file.path;

    res.json({
      success: true,
      filename: req.file.filename,
      originalname: req.file.originalname,
      size: req.file.size,
      path: req.file.path
    });
  } catch (error) {
    console.error('Error en upload:', error);
    res.status(500).json({ error: error.message });
  }
});

// Endpoint para iniciar el proceso
app.post('/api/start-process', async (req, res) => {
  try {
    const { firstRun } = req.body;

    if (!currentFilePath) {
      return res.status(400).json({ error: 'No hay archivo cargado' });
    }

    // Verificar que el archivo existe
    if (!fs.existsSync(currentFilePath)) {
      return res.status(400).json({ error: 'El archivo no existe' });
    }

    res.json({ success: true, message: 'Proceso iniciado' });

    // Ejecutar el script de puppeteer en un proceso hijo
    const scriptPath = path.join(__dirname, 'puppeteer-script.js');

    // Preparar argumentos
    const args = [
      scriptPath,
      currentFilePath,
      firstRun ? 'true' : 'false'
    ];

    currentProcess = spawn('node', args, {
      cwd: __dirname,
      env: { ...process.env, SOCKET_MODE: 'true' }
    });

    // Capturar stdout
    currentProcess.stdout.on('data', (data) => {
      const output = data.toString();
      console.log(output);
      // Emitir log al cliente
      io.emit('log', output);
    });

    // Capturar stderr
    currentProcess.stderr.on('data', (data) => {
      const error = data.toString();
      console.error(error);
      io.emit('log', `ERROR: ${error}`);
    });

    // Manejar cierre del proceso
    currentProcess.on('close', (code) => {
      if (code === 0) {
        io.emit('processComplete', {
          success: true,
          message: 'Proceso completado exitosamente'
        });
      } else {
        io.emit('processComplete', {
          success: false,
          message: `Proceso terminó con código ${code}`
        });
      }
      currentProcess = null;
    });

    // Manejar errores del proceso
    currentProcess.on('error', (error) => {
      console.error('Error en el proceso:', error);
      io.emit('log', `ERROR DEL PROCESO: ${error.message}`);
      io.emit('processComplete', {
        success: false,
        message: error.message
      });
      currentProcess = null;
    });

  } catch (error) {
    console.error('Error iniciando proceso:', error);
    res.status(500).json({ error: error.message });
  }
});

// Endpoint para descargar resultados
app.get('/api/download/:filename', (req, res) => {
  try {
    const filename = req.params.filename;
    const filepath = path.join(__dirname, filename);

    if (!fs.existsSync(filepath)) {
      return res.status(404).json({ error: 'Archivo no encontrado' });
    }

    res.download(filepath, filename, (err) => {
      if (err) {
        console.error('Error descargando archivo:', err);
        res.status(500).json({ error: 'Error al descargar el archivo' });
      }
    });
  } catch (error) {
    console.error('Error en download:', error);
    res.status(500).json({ error: error.message });
  }
});

// Socket.IO para comunicación en tiempo real
io.on('connection', (socket) => {
  console.log('Cliente conectado:', socket.id);

  // Manejar respuesta de captcha del cliente web
  socket.on('captchaResponse', (data) => {
    console.log('Respuesta de captcha recibida del cliente web:', data);
    // Reenviar a todos los clientes (incluyendo el puppeteer script)
    io.emit('captchaResponseReceived', data);
  });

  // Manejar solicitud de captcha desde el puppeteer script
  socket.on('captchaRequired', (data) => {
    console.log('Solicitud de captcha recibida del puppeteer script');
    // Reenviar solo a los clientes web (no al puppeteer script)
    socket.broadcast.emit('captchaRequired', data);
  });

  // Manejar logs desde el puppeteer script
  socket.on('log', (message) => {
    console.log('Log desde puppeteer:', message);
    // Reenviar solo a los clientes web
    socket.broadcast.emit('log', message);
  });

  // Manejar progreso desde el puppeteer script
  socket.on('progress', (data) => {
    console.log('Progreso:', data.current, '/', data.total);
    // Reenviar solo a los clientes web
    socket.broadcast.emit('progress', data);
  });

  // Manejar completado del proceso desde el puppeteer script
  socket.on('processComplete', (data) => {
    console.log('Proceso completado:', data.success ? 'exitoso' : 'con error');
    // Reenviar solo a los clientes web
    socket.broadcast.emit('processComplete', data);
  });

  socket.on('disconnect', () => {
    console.log('Cliente desconectado:', socket.id);
  });
});

// Iniciar servidor
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Servidor ejecutándose en http://localhost:${PORT}`);
  console.log(`Interfaz web disponible en http://localhost:${PORT}`);
});
