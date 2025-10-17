// Conectar con Socket.IO
const socket = io();

// Estado de la aplicación
let uploadedFile = null;
let uploadedFilePath = null;

// Elementos del DOM
const step1 = document.getElementById('step1');
const step2 = document.getElementById('step2');
const step3 = document.getElementById('step3');
const step4 = document.getElementById('step4');

const uploadZone = document.getElementById('uploadZone');
const fileInput = document.getElementById('fileInput');
const fileInfo = document.getElementById('fileInfo');
const fileName = document.getElementById('fileName');
const fileSize = document.getElementById('fileSize');
const btnRemove = document.getElementById('btnRemove');
const btnContinue = document.getElementById('btnContinue');

const btnBack1 = document.getElementById('btnBack1');
const btnStart = document.getElementById('btnStart');

const progressFill = document.getElementById('progressFill');
const progressPercentage = document.getElementById('progressPercentage');
const progressCounter = document.getElementById('progressCounter');
const currentRutInfo = document.getElementById('currentRutInfo');
const currentRUT = document.getElementById('currentRUT');
const currentRazonSocial = document.getElementById('currentRazonSocial');
const logsContainer = document.getElementById('logsContainer');
const btnClearLogs = document.getElementById('btnClearLogs');

const btnDownload = document.getElementById('btnDownload');
const btnNewProcess = document.getElementById('btnNewProcess');

const modalOverlay = document.getElementById('modalOverlay');
const captchaImage = document.getElementById('captchaImage');
const captchaInput = document.getElementById('captchaInput');
const btnSubmitCaptcha = document.getElementById('btnSubmitCaptcha');

const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');

// ========================================
// SOCKET.IO - Gestión de conexión
// ========================================

socket.on('connect', () => {
  console.log('Conectado al servidor');
  statusDot.className = 'status-dot connected';
  statusText.textContent = 'Conectado';
  addLog('✅ Conectado al servidor', 'success');
});

socket.on('disconnect', () => {
  console.log('Desconectado del servidor');
  statusDot.className = 'status-dot disconnected';
  statusText.textContent = 'Desconectado';
  addLog('⚠️ Desconectado del servidor', 'warning');
});

// ========================================
// SOCKET.IO - Eventos del proceso
// ========================================

socket.on('log', (message) => {
  addLog(message);
});

socket.on('progress', (data) => {
  updateProgress(data);
});

socket.on('captchaRequired', (data) => {
  showCaptchaModal(data.image);
});

socket.on('processComplete', (data) => {
  if (data.success) {
    addLog('✅ Proceso completado exitosamente', 'success');
    showStep(step4);
  } else {
    addLog(`❌ Error en el proceso: ${data.message}`, 'error');
  }
});

// ========================================
// PASO 1: Upload de archivo
// ========================================

// Click en la zona de upload
uploadZone.addEventListener('click', () => {
  fileInput.click();
});

// Selección de archivo
fileInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) {
    handleFileSelect(file);
  }
});

// Drag & Drop
uploadZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadZone.classList.add('drag-over');
});

uploadZone.addEventListener('dragleave', () => {
  uploadZone.classList.remove('drag-over');
});

uploadZone.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');

  const file = e.dataTransfer.files[0];
  if (file) {
    handleFileSelect(file);
  }
});

// Manejar selección de archivo
function handleFileSelect(file) {
  // Validar tipo de archivo
  const validExtensions = ['.csv', '.xlsx', '.xls'];
  const fileExtension = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();

  if (!validExtensions.includes(fileExtension)) {
    alert('Por favor selecciona un archivo CSV o Excel (.xlsx, .xls)');
    return;
  }

  uploadedFile = file;

  // Mostrar info del archivo
  fileName.textContent = file.name;
  fileSize.textContent = formatFileSize(file.size);

  uploadZone.style.display = 'none';
  fileInfo.style.display = 'block';
  btnContinue.disabled = false;

  // Subir archivo al servidor
  uploadFileToServer(file);
}

// Subir archivo al servidor
async function uploadFileToServer(file) {
  const formData = new FormData();
  formData.append('file', file);

  try {
    const response = await fetch('/api/upload', {
      method: 'POST',
      body: formData
    });

    const data = await response.json();

    if (data.success) {
      uploadedFilePath = data.path;
      console.log('Archivo subido exitosamente:', data);
    } else {
      alert('Error al subir el archivo: ' + data.error);
    }
  } catch (error) {
    console.error('Error:', error);
    alert('Error al subir el archivo');
  }
}

// Remover archivo
btnRemove.addEventListener('click', () => {
  uploadedFile = null;
  uploadedFilePath = null;
  fileInput.value = '';

  uploadZone.style.display = 'flex';
  fileInfo.style.display = 'none';
  btnContinue.disabled = true;
});

// Continuar a configuración
btnContinue.addEventListener('click', () => {
  showStep(step2);
});

// ========================================
// PASO 2: Configuración
// ========================================

btnBack1.addEventListener('click', () => {
  showStep(step1);
});

btnStart.addEventListener('click', async () => {
  const executionMode = document.querySelector('input[name="executionMode"]:checked').value;
  const firstRun = executionMode === 'first';

  // Ir al paso de procesamiento
  showStep(step3);

  // Limpiar logs
  logsContainer.innerHTML = '';
  addLog('🚀 Iniciando proceso...', 'success');

  // Iniciar el proceso en el servidor
  try {
    const response = await fetch('/api/start-process', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        firstRun
      })
    });

    const data = await response.json();

    if (data.success) {
      addLog('✅ Proceso iniciado correctamente', 'success');
    } else {
      addLog(`❌ Error al iniciar proceso: ${data.error}`, 'error');
    }
  } catch (error) {
    console.error('Error:', error);
    addLog(`❌ Error al iniciar proceso: ${error.message}`, 'error');
  }
});

// ========================================
// PASO 3: Procesamiento
// ========================================

// Actualizar progreso
function updateProgress(data) {
  const { current, total, percentage, currentRUT: rutActual, razonSocial } = data;

  progressFill.style.width = percentage + '%';
  progressPercentage.textContent = percentage + '%';
  progressCounter.textContent = `${current} / ${total} RUTs procesados`;

  // Mostrar info del RUT actual
  if (rutActual && razonSocial) {
    currentRutInfo.style.display = 'block';
    currentRUT.textContent = rutActual;
    currentRazonSocial.textContent = razonSocial;
  }
}

// Agregar entrada al log
function addLog(message, type = '') {
  const logEntry = document.createElement('p');
  logEntry.className = 'log-entry' + (type ? ' ' + type : '');
  logEntry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;

  logsContainer.appendChild(logEntry);
  logsContainer.scrollTop = logsContainer.scrollHeight;
}

// Limpiar logs
btnClearLogs.addEventListener('click', () => {
  logsContainer.innerHTML = '';
  addLog('Logs limpiados');
});

// ========================================
// PASO 4: Resultados
// ========================================

btnDownload.addEventListener('click', () => {
  window.location.href = '/api/download/Verificación SII.xlsx';
});

btnNewProcess.addEventListener('click', () => {
  // Reset
  uploadedFile = null;
  uploadedFilePath = null;
  fileInput.value = '';
  uploadZone.style.display = 'flex';
  fileInfo.style.display = 'none';
  btnContinue.disabled = true;

  progressFill.style.width = '0%';
  progressPercentage.textContent = '0%';
  progressCounter.textContent = '0 / 0 RUTs procesados';
  currentRutInfo.style.display = 'none';
  logsContainer.innerHTML = '<p class="log-entry">Esperando inicio del proceso...</p>';

  showStep(step1);
});

// ========================================
// MODAL DE CAPTCHA
// ========================================

function showCaptchaModal(imageBase64) {
  captchaImage.src = imageBase64;
  captchaInput.value = '';
  modalOverlay.style.display = 'flex';
  captchaInput.focus();
}

function hideCaptchaModal() {
  modalOverlay.style.display = 'none';
}

btnSubmitCaptcha.addEventListener('click', () => {
  const code = captchaInput.value.trim();

  if (!code) {
    alert('Por favor ingresa el código del captcha');
    return;
  }

  // Enviar respuesta al servidor
  socket.emit('captchaResponse', { code });

  addLog(`📸 Captcha enviado: ${code}`, 'success');

  hideCaptchaModal();
});

// Enviar captcha con Enter
captchaInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    btnSubmitCaptcha.click();
  }
});

// ========================================
// UTILIDADES
// ========================================

// Mostrar paso específico
function showStep(stepElement) {
  step1.style.display = 'none';
  step2.style.display = 'none';
  step3.style.display = 'none';
  step4.style.display = 'none';

  stepElement.style.display = 'block';
}

// Formatear tamaño de archivo
function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';

  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

// ========================================
// INICIALIZACIÓN
// ========================================

// Mostrar paso 1 al cargar
showStep(step1);

// Log inicial
setTimeout(() => {
  if (socket.connected) {
    addLog('✅ Aplicación lista para usar', 'success');
  }
}, 500);
