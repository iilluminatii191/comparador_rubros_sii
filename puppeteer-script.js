const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

const fs = require('fs');
const path = require('path');
const readline = require('readline');

// Importar Socket.IO cliente si estamos en modo Socket
let socketClient = null;

// Conectar al servidor Socket.IO si estamos en modo spawn
if (process.env.SOCKET_MODE === 'true') {
  const io = require('socket.io-client');
  socketClient = io('http://localhost:3000', {
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionAttempts: 10
  });

  socketClient.on('connect', () => {
    console.log('✅ Puppeteer script conectado al servidor Socket.IO');
  });

  socketClient.on('disconnect', () => {
    console.log('⚠️ Puppeteer script desconectado del servidor');
  });

  socketClient.on('error', (error) => {
    console.error('❌ Error en Socket.IO cliente:', error);
  });
}

// Helper para emitir logs tanto a consola como a Socket.IO
function log(message) {
  console.log(message);
  if (socketClient && socketClient.connected) {
    socketClient.emit('log', message);
  }
}

// Función para preguntar al usuario (mantiene compatibilidad con modo terminal)
function askQuestion(query) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise(resolve => {
    rl.question(query, answer => {
      rl.close();
      resolve(answer);
    });
  });
}

// Nueva función para solicitar captcha via Socket.IO
function askCaptchaViaSocket(captchaImageSrc) {
  return new Promise((resolve) => {
    if (!socketClient || !socketClient.connected) {
      // Si no hay Socket.IO, usar el método tradicional
      log('Socket.IO no disponible, esperando entrada manual...');
      resolve('');
      return;
    }

    log('📸 Solicitando captcha al usuario via web...');

    // Emitir evento captchaRequired con la imagen
    socketClient.emit('captchaRequired', {
      image: captchaImageSrc,
      timestamp: new Date().toISOString()
    });

    // Escuchar la respuesta del cliente
    const timeout = setTimeout(() => {
      log('⚠️ Timeout esperando captcha, usando entrada vacía');
      socketClient.off('captchaResponseReceived'); // Limpiar el listener
      resolve('');
    }, 300000); // 5 minutos de timeout

    socketClient.once('captchaResponseReceived', (data) => {
      clearTimeout(timeout);
      log(`✅ Captcha recibido: ${data.code}`);
      resolve(data.code);
    });
  });
}

// Función para esperar un tiempo específico
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function randomDelay(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Función para validar y formatear RUT
function validarFormatearRut(rutOriginal) {
  if (!rutOriginal) return { isValid: false, rutFormateado: '', rutSinFormato: '', dv: '' };

  // Eliminar todos los caracteres no numéricos excepto K o k
  let rutLimpio = rutOriginal.toString().replace(/[^0-9Kk]/g, '');

  // Si el rut limpio está vacío o tiene menos de 2 caracteres, es inválido
  if (rutLimpio.length < 2) {
    return { isValid: false, rutFormateado: '', rutSinFormato: '', dv: '' };
  }

  // Extraer DV (último carácter)
  const dv = rutLimpio.charAt(rutLimpio.length - 1).toUpperCase();
  let rutSinDV = rutLimpio.slice(0, -1);

  // En Chile los RUTs válidos tienen al menos 7 dígitos (incluyendo el DV)
  // Si es más corto, es inválido
  if (rutSinDV.length < 6) {
    return { isValid: false, rutFormateado: '', rutSinFormato: '', dv: '' };
  }

  // Validar DV usando el algoritmo
  const dvCalculado = calcularDV(rutSinDV);
  const isValid = dv === dvCalculado;

  // Formatear RUT con puntos y guión
  const rutFormateado = formatearRutConPuntos(rutSinDV) + '-' + dv;
  const rutSinFormato = rutSinDV + '-' + dv;

  return {
    isValid,
    rutFormateado,
    rutSinFormato,
    rutSinDV,
    dv
  };
}

// Función para calcular el dígito verificador de un RUT
function calcularDV(rutSinDV) {
  const factor = [2, 3, 4, 5, 6, 7];
  let sum = 0;
  let index = 0;

  // Sumar productos
  for (let i = rutSinDV.length - 1; i >= 0; i--) {
    sum += parseInt(rutSinDV.charAt(i)) * factor[index % factor.length];
    index++;
  }

  // Calcular dígito
  const resto = sum % 11;
  const dv = 11 - resto;

  if (dv === 11) return '0';
  if (dv === 10) return 'K';
  return dv.toString();
}

// Función para formatear el RUT con puntos
function formatearRutConPuntos(rutSinDV) {
  let result = '';
  let rutRev = rutSinDV.split('').reverse().join('');

  for (let i = 0; i < rutRev.length; i++) {
    result = rutRev.charAt(i) + result;
    if ((i + 1) % 3 === 0 && i + 1 < rutRev.length) {
      result = '.' + result;
    }
  }

  return result;
}

// Función para crear un nombre de archivo seguro
function getNombreArchivoSeguro(libro, rut, razonSocial, extension = 'png') {
  // Escapar caracteres no válidos para nombres de archivo en Windows
  let nombreSeguro = `${libro} - ${rut} - ${razonSocial}`.replace(/[\\/:*?"<>|]/g, '_');

  // Truncar si excede los 30 caracteres (sin contar la extensión)
  if (nombreSeguro.length > 30) {
    nombreSeguro = nombreSeguro.substring(0, 30);
  }

  return `${nombreSeguro}.${extension}`;
}

// Función para limpiar texto para comparación
function limpiarTexto(texto) {
  if (!texto) return '';
  return texto.toLowerCase()
    .replace(/[áàäâ]/g, 'a')
    .replace(/[éèëê]/g, 'e')
    .replace(/[íìïî]/g, 'i')
    .replace(/[óòöô]/g, 'o')
    .replace(/[úùüû]/g, 'u')
    .replace(/[ñ]/g, 'n')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Función auxiliar para calcular distancia de Levenshtein
function distanciaLevenshtein(str1, str2) {
  const matriz = [];

  for (let i = 0; i <= str2.length; i++) {
    matriz[i] = [i];
  }

  for (let j = 0; j <= str1.length; j++) {
    matriz[0][j] = j;
  }

  for (let i = 1; i <= str2.length; i++) {
    for (let j = 1; j <= str1.length; j++) {
      if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
        matriz[i][j] = matriz[i - 1][j - 1];
      } else {
        matriz[i][j] = Math.min(
          matriz[i - 1][j - 1] + 1, // substitución
          matriz[i][j - 1] + 1,     // inserción
          matriz[i - 1][j] + 1      // eliminación
        );
      }
    }
  }

  return matriz[str2.length][str1.length];
}

// Función auxiliar para calcular similitud entre dos palabras
function calcularSimilitud(palabra1, palabra2) {
  if (palabra1 === palabra2) return 1;

  const maxLen = Math.max(palabra1.length, palabra2.length);
  if (maxLen === 0) return 1;

  const distancia = distanciaLevenshtein(palabra1, palabra2);
  return (maxLen - distancia) / maxLen;
}

// Función auxiliar para obtener la raíz de una palabra (stem básico)
function obtenerRaiz(palabra) {
  if (palabra.length <= 4) return palabra;

  // Reglas básicas de stemming en español
  const sufijos = [
    'cion', 'sion', 'idad', 'mente', 'oso', 'osa', 'ico', 'ica',
    'ante', 'ente', 'ar', 'er', 'ir', 'ado', 'ido', 'ando', 'iendo',
    'ual', 'ales', 'ble', 'ivo', 'iva', 'ado', 'ida'
  ];

  for (const sufijo of sufijos) {
    if (palabra.endsWith(sufijo) && palabra.length > sufijo.length + 2) {
      return palabra.substring(0, palabra.length - sufijo.length);
    }
  }

  return palabra;
}

// Función mejorada para encontrar coincidencias entre rubros
function encontrarCoincidencias(rubroEsperado, rubrosSII) {
  const rubroEsperadoLimpio = limpiarTexto(rubroEsperado);
  const palabrasEsperadas = rubroEsperadoLimpio.split(' ').filter(p => p.length > 2);

  let mejorCoincidencia = null;
  let mejorPuntaje = 0;
  let terminosCoincidentes = [];

  for (const rubroSII of rubrosSII) {
    const rubroSIILimpio = limpiarTexto(rubroSII);
    const palabrasSII = rubroSIILimpio.split(' ').filter(p => p.length > 2);
    let puntaje = 0;
    let coincidenciasLocales = [];

    // === REGLAS EXISTENTES (sin cambios) ===

    // 1. Buscar coincidencias exactas de palabras
    for (const palabra of palabrasEsperadas) {
      if (rubroSIILimpio.includes(palabra)) {
        puntaje += 2;
        coincidenciasLocales.push(palabra);
      }
    }

    // 2. Buscar coincidencias parciales (subcadenas)
    for (const palabra of palabrasEsperadas) {
      if (palabra.length > 3) {
        const subcadenas = [];
        for (let i = 0; i <= palabra.length - 3; i++) {
          subcadenas.push(palabra.substring(i, i + 3));
        }

        for (const sub of subcadenas) {
          if (rubroSIILimpio.includes(sub) && !coincidenciasLocales.includes(sub)) {
            puntaje += 0.5;
            coincidenciasLocales.push(sub);
          }
        }
      }
    }

    // 3. Buscar si el rubro esperado está contenido en el SII o viceversa
    if (rubroSIILimpio.includes(rubroEsperadoLimpio)) {
      puntaje += 5;
      coincidenciasLocales.push('coincidencia completa');
    } else if (rubroEsperadoLimpio.includes(rubroSIILimpio)) {
      puntaje += 3;
      coincidenciasLocales.push('contenido parcial');
    }

    // === NUEVAS REGLAS MEJORADAS ===

    // 4. Similitud de palabras individuales (Levenshtein)
    for (const palabraEsperada of palabrasEsperadas) {
      for (const palabraSII of palabrasSII) {
        const similitud = calcularSimilitud(palabraEsperada, palabraSII);

        // Si la similitud es muy alta (≥80%), dar puntos extra
        if (similitud >= 0.8 && similitud < 1) {
          const puntosSimilitud = similitud >= 0.8 ? 1.5 : similitud * 1.5;
          puntaje += puntosSimilitud;
          coincidenciasLocales.push(`similitud alta: ${palabraEsperada}≈${palabraSII}`);
        }
      }
    }

    // 5. Análisis de raíces (stemming)
    for (const palabraEsperada of palabrasEsperadas) {
      const raizEsperada = obtenerRaiz(palabraEsperada);

      for (const palabraSII of palabrasSII) {
        const raizSII = obtenerRaiz(palabraSII);

        // Si las raíces coinciden y no es la palabra completa
        if (raizEsperada === raizSII && raizEsperada !== palabraEsperada && raizEsperada.length > 3) {
          puntaje += 1.2;
          coincidenciasLocales.push(`raíz común: ${raizEsperada}`);
        }
      }
    }

    // 6. Bonificación para palabras muy cortas con alta similitud
    for (const palabraEsperada of palabrasEsperadas) {
      if (palabraEsperada.length <= 6) {
        for (const palabraSII of palabrasSII) {
          const distancia = distanciaLevenshtein(palabraEsperada, palabraSII);

          // Si solo hay 1-2 caracteres de diferencia en palabras cortas
          if (distancia <= 2 && Math.abs(palabraEsperada.length - palabraSII.length) <= 2) {
            puntaje += 0.8;
            coincidenciasLocales.push(`similar corta: ${palabraEsperada}≈${palabraSII}`);
          }
        }
      }
    }

    if (puntaje > mejorPuntaje) {
      mejorPuntaje = puntaje;
      mejorCoincidencia = rubroSII;
      terminosCoincidentes = [...coincidenciasLocales];
    }
  }

  // Reducir el umbral para aprovechar las nuevas reglas
  if (mejorPuntaje >= 1.0) { // Cambio de 1.2 a 1.0
    return {
      rubroCoincidente: mejorCoincidencia,
      terminosCoincidentes: terminosCoincidentes.join(', '),
      hayCoincidencia: true,
      puntaje: mejorPuntaje
    };
  }

  return {
    rubroCoincidente: null,
    terminosCoincidentes: '',
    hayCoincidencia: false,
    puntaje: 0
  };
}

///////////////////////////////////
// LECTURA/ESCRITURA CSV Y EXCEL //
// Función para detectar el separador del CSV (detecta entre , ; y |)
function detectarSeparadorCSV(contenido) {
  const primeraLinea = contenido.split('\n')[0];

  const contienePipe = primeraLinea.includes('|');
  const contienePuntoComa = primeraLinea.includes(';');
  const contieneComa = primeraLinea.includes(',');

  // Contar ocurrencias de cada separador
  const countPipe = (primeraLinea.match(/\|/g) || []).length;
  const countPuntoComa = (primeraLinea.match(/;/g) || []).length;
  const countComa = (primeraLinea.match(/,/g) || []).length;

  // Determinar cuál es el separador más común
  if (countPipe > countPuntoComa && countPipe > countComa) return '|';
  if (countPuntoComa > countPipe && countPuntoComa > countComa) return ';';
  if (countComa > countPipe && countComa > countPuntoComa) return ',';

  // Si hay empate o no se encuentra ninguno, priorizamos en este orden
  if (contienePuntoComa) return ';';
  if (contienePipe) return '|';
  if (contieneComa) return ',';

  // Por defecto usamos punto y coma si no detectamos ninguno
  return ';';
}

// Función para guardar los resultados en un archivo Excel con formato
async function guardarResultadosExcel(resultados, rutaExcel) {
  await verificarInstalacionExcelJS();
  const ExcelJS = require('exceljs');

  try {
    const workbook = new ExcelJS.Workbook();

    // Configurar metadatos del libro
    workbook.creator = 'Verificador SII';
    workbook.lastModifiedBy = 'Verificador SII';
    workbook.created = new Date();
    workbook.modified = new Date();

    // Colores
    const colorEncabezado = '002060';
    const colorEncabezadoGris = 'ADADAD';
    const colorVerdeOscuro = '006400';
    const colorRojo = 'FF0000';
    const colorGrisOscuro = '404040';
    const colorNaranja = 'FFA500';
    const colorAmarillo = 'FFFF00';
    const colorVerde = '00FF00';

    // Agrupar resultados por RUT para procesar correctamente
    const resultadosPorRUT = new Map();

    // Agrupar todos los resultados por RUT
    for (const resultado of resultados) {
      const rut = resultado.RUT;

      if (!resultadosPorRUT.has(rut)) {
        resultadosPorRUT.set(rut, {
          rut,
          razonSocialEsperada: resultado['Razón Social Esperada'],
          razonSocialObtenida: resultado['Razón Social Obtenida'],
          vRS: resultado['V° RS'],
          rubrosSII: resultado.rubrosSII || [],
          observaciones: resultado['Observaciones'] || '',
          vSII: resultado['V° SII'] || '',
          rubrosEsperados: []
        });
      }

      // Agregar el rubro esperado si existe
      if (resultado['Rubro Esperado']) {
        resultadosPorRUT.get(rut).rubrosEsperados.push(resultado['Rubro Esperado']);
      }
    }

    // Expandir resultados: un rubro por fila
    const resultadosExpandidos = [];
    const resumenPorRUT = new Map();
    const analisisDetallado = [];

    // Procesar cada RUT
    for (const [rut, datosRUT] of resultadosPorRUT) {
      const razonSocial = datosRUT.razonSocialObtenida || datosRUT.razonSocialEsperada;
      const rubrosSII = datosRUT.rubrosSII;
      const rubrosEsperados = datosRUT.rubrosEsperados;
      const observaciones = datosRUT.observaciones;
      const vSII = datosRUT.vSII;

      // Inicializar resumen para este RUT
      resumenPorRUT.set(rut, {
        rut,
        razonSocial,
        coincidencias: 0,
        observaciones: observaciones,
        esValido: vSII !== 'ERROR!' && vSII !== 'N/A'
      });

      // Rastrear qué rubros SII ya tuvieron coincidencias
      const rubrosSIIUsados = new Set();

      // PASO 1: Procesar comparaciones 1 a 1 entre rubros esperados y rubros SII
      for (const rubroEsperado of rubrosEsperados) {
        const coincidencia = encontrarCoincidencias(rubroEsperado, rubrosSII);

        // Determinar el nuevo V° SII basado en coincidencias
        let nuevoVSII = 'ERROR!';
        if (vSII !== 'ERROR!' && vSII !== 'N/A') {
          nuevoVSII = coincidencia.hayCoincidencia ? 'P' : 'X';
        }

        // Agregar al análisis detallado
        analisisDetallado.push({
          'Origen Dato': 'CSV',
          'RUT': rut,
          'Razón Social': razonSocial,
          'Rubro Esperado': rubroEsperado,
          'Rubro Coincidente': coincidencia.rubroCoincidente || 'N/A',
          'Términos Coincidentes': coincidencia.terminosCoincidentes || 'N/A',
          'Conteo': coincidencia.hayCoincidencia ? '1' : 'Sin coincidencia',
          hayCoincidencia: coincidencia.hayCoincidencia
        });

        // Si hubo coincidencia, marcar el rubro SII como usado y actualizar contadores
        if (coincidencia.hayCoincidencia) {
          rubrosSIIUsados.add(coincidencia.rubroCoincidente);
          const resumen = resumenPorRUT.get(rut);
          resumen.coincidencias++;
        }

        // Crear fila expandida
        resultadosExpandidos.push({
          RUT: rut,
          'Razón Social Esperada': datosRUT.razonSocialEsperada,
          'Razón Social Obtenida': razonSocial,
          'V° RS': datosRUT.vRS,
          'Rubro': rubroEsperado,
          'Rubro SII Coincidente': coincidencia.rubroCoincidente || 'N/A',
          'V° SII': nuevoVSII,
          'Observaciones': observaciones + (coincidencia.hayCoincidencia ? '; Rubro coincidente encontrado' : '; Sin coincidencia de rubro'),
          hayCoincidenciaVSII: coincidencia.hayCoincidencia
        });
      }

      // PASO 2: Procesar rubros SII que NO tuvieron coincidencias (solo UNA VEZ por RUT)
      for (const rubroSII of rubrosSII) {
        if (!rubrosSIIUsados.has(rubroSII)) {
          // Agregar al análisis detallado
          analisisDetallado.push({
            'Origen Dato': 'SII sin coincidencias',
            'RUT': rut,
            'Razón Social': razonSocial,
            'Rubro Esperado': 'N/A',
            'Rubro Coincidente': rubroSII,
            'Términos Coincidentes': 'N/A',
            'Conteo': 'Sin coincidencia',
            hayCoincidencia: false
          });

          // Crear fila expandida para rubros SII sin coincidencia
          resultadosExpandidos.push({
            RUT: rut,
            'Razón Social Esperada': datosRUT.razonSocialEsperada,
            'Razón Social Obtenida': razonSocial,
            'V° RS': datosRUT.vRS,
            'Rubro': 'Rubro SII adicional',
            'Rubro SII Coincidente': rubroSII,
            'V° SII': vSII !== 'ERROR!' && vSII !== 'N/A' ? 'X' : vSII,
            'Observaciones': observaciones + '; Rubro SII sin coincidencia con esperado',
            hayCoincidenciaVSII: false
          });
        }
      }

      // PASO 3: Si no hay rubros esperados ni SII, crear una fila básica
      if (rubrosEsperados.length === 0 && rubrosSII.length === 0) {
        resultadosExpandidos.push({
          RUT: rut,
          'Razón Social Esperada': datosRUT.razonSocialEsperada,
          'Razón Social Obtenida': razonSocial,
          'V° RS': datosRUT.vRS,
          'Rubro': 'N/A',
          'Rubro SII Coincidente': 'N/A',
          'V° SII': vSII,
          'Observaciones': observaciones,
          hayCoincidenciaVSII: false
        });
      }
    }

    // Crear hoja principal "Chequeo 0" (en lugar de hojas por libro)
    const worksheet = workbook.addWorksheet('Chequeo 0');

    const columnas = [
      'RUT',
      'Razón Social Esperada',
      'Razón Social Obtenida',
      'V° RS',
      'Rubro',
      'Rubro SII Coincidente',
      'V° SII',
      'Observaciones'
    ];

    worksheet.columns = columnas.map(columna => ({
      header: columna,
      key: columna,
      width: 25
    }));

    // Formato del encabezado
    const headerRow = worksheet.getRow(1);
    headerRow.eachCell((cell, colNumber) => {
      let colorFondo = colorEncabezado;
      let colorLetra = 'FFFFFF';

      const columnName = columnas[colNumber - 1];
      if (columnName === 'RUT' || columnName === 'Razón Social Esperada') {
        colorFondo = colorEncabezadoGris;
        colorLetra = '000000';
      }

      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: colorFondo }
      };

      cell.font = {
        name: 'Calibri',
        color: { argb: colorLetra },
        bold: true,
        size: 10
      };

      cell.alignment = {
        vertical: 'middle',
        horizontal: 'center'
      };
    });

    // Añadir los datos
    resultadosExpandidos.forEach(resultado => {
      const row = {};
      columnas.forEach(columna => {
        row[columna] = resultado[columna] || '';
      });
      worksheet.addRow(row);
    });

    // Aplicar formato condicional
    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1) {
        const vRS = row.getCell('V° RS').value;
        const vSII = row.getCell('V° SII').value;
        const rubroCoincidente = row.getCell('Rubro SII Coincidente').value;

        // Obtener el resultado correspondiente para verificar coincidencias
        const resultadoActual = resultadosExpandidos[rowNumber - 2]; // -2 porque empezamos desde la fila 2

        row.eachCell((cell, colNumber) => {
          const columnName = columnas[colNumber - 1];

          cell.font = {
            name: 'Calibri',
            size: 10
          };

          if (columnName === 'V° RS' || columnName === 'V° SII') {
            cell.alignment = {
              horizontal: 'center',
              vertical: 'middle'
            };
            cell.font.bold = true;
          }

          if (columnName === 'Observaciones') {
            cell.font.italic = true;
            cell.font.color = { argb: colorGrisOscuro };
          }
        });

        // Formato para V° RS
        const cellVRS = row.getCell('V° RS');
        if (vRS === 'NO') {
          cellVRS.font.color = { argb: colorRojo };
        } else if (vRS === 'SÍ') {
          cellVRS.font.color = { argb: colorVerdeOscuro };
        }

        // Formato para V° SII - NUEVA LÓGICA con Wingdings 2
        const cellVSII = row.getCell('V° SII');
        if (vSII === 'N/A' || vSII === 'ERROR!') {
          cellVSII.font.color = { argb: colorRojo };
        } else if (vSII === 'P') {
          // P en verde cuando hay coincidencia
          cellVSII.font = {
            name: 'Wingdings 2',
            size: 10,
            bold: true,
            color: { argb: colorVerdeOscuro }
          };
        } else if (vSII === 'X') {
          // X en naranja cuando no hay coincidencia
          cellVSII.font = {
            name: 'Wingdings 2',
            size: 10,
            bold: true,
            color: { argb: colorNaranja }
          };
        } else {
          // Para cualquier otro valor, usar Wingdings 2
          cellVSII.font = {
            name: 'Wingdings 2',
            size: 10,
            bold: true
          };
        }

        // Formato para Rubro SII Coincidente
        const cellRubroCoincidente = row.getCell('Rubro SII Coincidente');
        if (rubroCoincidente === 'N/A') {
          cellRubroCoincidente.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: colorAmarillo }
          };
        }
      }
    });

    // Ajustar ancho de columnas
    worksheet.columns.forEach(column => {
      let maxLength = 0;
      column.eachCell({ includeEmpty: true }, (cell) => {
        const columnLength = cell.value ? cell.value.toString().length : 10;
        if (columnLength > maxLength) {
          maxLength = columnLength;
        }
      });
      column.width = Math.min(maxLength + 2, 50);
    });

    // Crear hoja "Resumen Análisis"
    const resumenSheet = workbook.addWorksheet('Resumen Análisis');
    resumenSheet.columns = [
      { header: 'RUT', key: 'RUT', width: 15 },
      { header: 'Razón Social', key: 'Razón Social', width: 40 },
      { header: 'Coincidencias', key: 'Coincidencias', width: 15 }
    ];

    // Formato del encabezado del resumen
    const resumenHeaderRow = resumenSheet.getRow(1);
    resumenHeaderRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: colorEncabezado }
      };
      cell.font = {
        name: 'Calibri',
        color: { argb: 'FFFFFF' },
        bold: true,
        size: 10
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: 'center'
      };
    });

    // Agregar datos del resumen
    for (const [rut, datos] of resumenPorRUT) {
      const fila = {
        'RUT': rut,
        'Razón Social': datos.razonSocial,
        'Coincidencias': datos.esValido ? datos.coincidencias.toString() : datos.observaciones
      };

      const row = resumenSheet.addRow(fila);

      // Aplicar formato condicional
      if (!datos.esValido) {
        // Fila completa en naranja para errores
        row.eachCell((cell) => {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: colorNaranja }
          };
          cell.font = {
            name: 'Calibri',
            size: 10,
            bold: true
          };
        });
      } else if (datos.coincidencias === 0) {
        // Celda de coincidencias en rojo si es 0
        const cellCoincidencias = row.getCell('Coincidencias');
        cellCoincidencias.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: colorRojo }
        };
        cellCoincidencias.font = {
          name: 'Calibri',
          size: 10,
          bold: true,
          color: { argb: 'FFFFFF' }
        };
      }
    }

    // Crear hoja "Análisis Detallado"
    const analisisSheet = workbook.addWorksheet('Análisis Detallado');
    const columnasAnalisis = [
      'Origen Dato',
      'RUT',
      'Razón Social',
      'Rubro Esperado',
      'Rubro Coincidente',
      'Términos Coincidentes',
      'Conteo'
    ];

    analisisSheet.columns = columnasAnalisis.map(columna => ({
      header: columna,
      key: columna,
      width: 25
    }));

    // Formato del encabezado del análisis
    const analisisHeaderRow = analisisSheet.getRow(1);
    analisisHeaderRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: colorEncabezado }
      };
      cell.font = {
        name: 'Calibri',
        color: { argb: 'FFFFFF' },
        bold: true,
        size: 10
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: 'center'
      };
    });

    // Agregar datos del análisis detallado
    analisisDetallado.forEach(item => {
      const row = analisisSheet.addRow(item);

      // Aplicar formato condicional
      const cellRubroCoincidente = row.getCell('Rubro Coincidente');
      const cellConteo = row.getCell('Conteo');

      if (item['Rubro Coincidente'] === 'N/A') {
        cellRubroCoincidente.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: colorAmarillo }
        };
      }

      if (item.hayCoincidencia && item['Conteo'] === '1') {
        cellConteo.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: colorVerde }
        };
        cellConteo.font = {
          name: 'Calibri',
          size: 10,
          bold: true
        };
      } else if (item['Conteo'] === 'Sin coincidencia') {
        cellConteo.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: colorRojo }
        };
        cellConteo.font = {
          name: 'Calibri',
          size: 10,
          bold: true,
          color: { argb: 'FFFFFF' }
        };
      }
    });

    // Añadir hoja de progreso (oculta)
    const progresoSheet = workbook.addWorksheet('_Progreso', {
      hidden: true
    });

    progresoSheet.columns = [
      { header: 'RUT', key: 'rut', width: 15 },
      { header: 'Procesado SII', key: 'sii', width: 15 },
      { header: 'Timestamp', key: 'timestamp', width: 20 }
    ];

    // Registrar el progreso de cada RUT
    resultados.forEach(resultado => {
      const rut = resultado.RUT;
      const siiProcesado = resultado['V° SII'] && resultado['V° SII'] !== '' ? 'SI' : 'NO';

      progresoSheet.addRow({
        rut,
        sii: siiProcesado,
        timestamp: new Date().toISOString()
      });
    });

    await workbook.xlsx.writeFile(rutaExcel);
    log(`📊 Excel guardado con ${resultados.length} registros originales.`);
    log(`📋 Resultados expandidos: ${resultadosExpandidos.length} filas`);
    log(`📈 Resumen: ${resumenPorRUT.size} RUTs únicos`);
    log(`🔍 Análisis detallado: ${analisisDetallado.length} comparaciones`);
    return true;
  } catch (error) {
    log('Error guardando resultados en Excel: ' + error.message);
    return false;
  }
}

// Función para leer un Excel existente y obtener los datos
async function leerResultadosExcel(rutaExcel) {
  await verificarInstalacionExcelJS();
  const ExcelJS = require('exceljs');

  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(rutaExcel);

    let resultados = [];
    let ultimoRUTProcesadoSII = '';

    // Verificar si existe la hoja de progreso
    const progresoSheet = workbook.getWorksheet('_Progreso');
    if (progresoSheet) {
      progresoSheet.eachRow((row, rowNumber) => {
        if (rowNumber > 1) {
          const rut = row.getCell('rut').value;
          const siiProcesado = row.getCell('sii').value;

          if (siiProcesado === 'SI') {
            ultimoRUTProcesadoSII = rut;
          }
        }
      });
    }

    // Leer todas las hojas excepto las especiales
    workbook.eachSheet((worksheet, sheetId) => {
      if (worksheet.name !== '_Progreso' &&
          worksheet.name !== 'Resumen Análisis' &&
          worksheet.name !== 'Análisis Detallado') {
        const libro = worksheet.name;

        // Leer encabezados
        const encabezados = [];
        const headerRow = worksheet.getRow(1);
        headerRow.eachCell((cell) => {
          encabezados.push(cell.value);
        });

        // Leer datos
        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber > 1) {
            const resultado = {
              Libro: libro
            };

            encabezados.forEach((encabezado, index) => {
              resultado[encabezado] = row.getCell(index + 1).value || '';
            });

            resultados.push(resultado);
          }
        });
      }
    });

    return {
      resultados,
      ultimoRUTProcesadoSII
    };
  } catch (error) {
    log('Error leyendo resultados del Excel: ' + error.message);
    return {
      resultados: [],
      ultimoRUTProcesadoSII: ''
    };
  }
}

// Función para procesar un archivo CSV y generar Excel directamente
async function procesarDatos(rutaEntrada, resultadosSIIDir, excelSalida) {
  // Verificar que el archivo existe
  if (!fs.existsSync(rutaEntrada)) {
    log(`El archivo ${rutaEntrada} no existe.`);
    return;
  }

  // Determinar si es un CSV o un Excel
  const esExcel = rutaEntrada.toLowerCase().endsWith('.xlsx') || rutaEntrada.toLowerCase().endsWith('.xls');

  let registros = [];

  if (esExcel) {
    // Leer desde Excel directamente
    const { resultados } = await leerResultadosExcel(rutaEntrada);
    registros = resultados;
  } else {
    // Leer el CSV de entrada con codificación UTF-8
    const contenido = fs.readFileSync(rutaEntrada, 'utf8');

    // Detectar el separador del CSV
    const separador = detectarSeparadorCSV(contenido);
    log(`Separador detectado: "${separador}"`);

    // Parsear el CSV
    const lineas = contenido.split('\n').filter(linea => linea.trim() !== '');
    const encabezados = lineas[0].split(separador).map(h => h.trim());

    log(`Encabezados detectados: ${encabezados.join(', ')}`);

    // Verificar que tenemos al menos 3 columnas (RUT, Razón Social, Rubro Esperado)
    if (encabezados.length < 3) {
      log('El CSV debe tener al menos 3 columnas: RUT, Razón Social, Rubro Esperado');
      return;
    }

    // Procesar datos
    for (let i = 1; i < lineas.length; i++) {
      const valores = lineas[i].split(separador).map(v => v.trim());

      // Crear objeto con las propiedades esperadas
      const registro = {
        'RUT': valores[0] || '',
        'Razón Social Esperada': valores[1] || '',
        'Rubro Esperado': valores[2] || '',
        'Libro': valores[3] || 'Sin Libro' // Opcional, cuarta columna
      };

      registros.push(registro);
    }
  }

  log(`Se encontraron ${registros.length} registros en el archivo de entrada.`);

  // Procesar todas las consultas al SII
  const resultadosFinales = await procesarConsultasSII(registros, resultadosSIIDir);

  // Guardar resultados en Excel
  await guardarResultadosExcel(resultadosFinales, excelSalida);

  log('\n===== Proceso completado =====');
  log(`Se procesaron ${resultadosFinales.length} registros.`);
  log(`Los resultados se guardaron en: ${excelSalida}`);
}

// Instalar ExcelJS si no está disponible
async function verificarInstalacionExcelJS() {
  try {
    require('exceljs');
    return true;
  } catch (e) {
    log('⚠️ La librería ExcelJS no está instalada. Instalándola automáticamente...');
    log('Esto puede tomar unos momentos. Por favor, espere...');

    const { execSync } = require('child_process');
    execSync('npm install exceljs', { stdio: 'inherit' });

    log('✅ ExcelJS instalado correctamente.');
    return true;
  }
}

///////////////////////////////////

// Función para consultar el SII con manejo optimizado de captcha
async function consultarSII(page, rutInfo, captchaPage) {
  let result = {
    razonSocialObtenida: '',
    rubrosSII: [],
    validacionSII: '',
    observaciones: '',
    error: null
  };

  try {
    // Si el RUT es demasiado corto, considerarlo inválido directamente
    if (rutInfo.rutSinDV.length < 6) {
      log(`🚫 RUT demasiado corto: ${rutInfo.rutFormateado}`);
      result.error = 'RUT demasiado corto (menos de 7 dígitos)';
      result.validacionSII = 'ERROR!';
      result.observaciones = 'RUT inválido por longitud';
      return result;
    }

    // Almacenar la URL actual antes de navegar al SII
    const urlActual = page.url();

    // Verificar si necesitamos navegar a la página del SII
    const esPaginaSII = urlActual.includes('zeus.sii.cl/cvc/stc/stc.html');

    if (!esPaginaSII) {
      await page.goto('https://zeus.sii.cl/cvc/stc/stc.html', {
        waitUntil: 'networkidle2',
        timeout: 60000
      });
    } else {
      // Si ya estamos en la página del SII, verificamos si hay que limpiar campos
      const rutActual = await page.evaluate(() => {
        return document.querySelector('input#RUT').value || '';
      });

      // Si el RUT actual es diferente al que queremos consultar, limpiamos los campos
      if (rutActual !== rutInfo.rutSinDV) {
        await page.evaluate(() => {
          document.querySelector('input#RUT').value = '';
          document.querySelector('input#DV').value = '';
          // No limpiamos el captcha para intentar reutilizarlo
        });
      } else {
        log('RUT ya ingresado, reutilizando formulario.');
      }
    }

    // Ingresar RUT y DV solo si están vacíos o son diferentes
    const camposActuales = await page.evaluate((rutSinDV, dv) => {
      const rutActual = document.querySelector('input#RUT').value || '';
      const dvActual = document.querySelector('input#DV').value || '';

      // Si los campos están vacíos o son diferentes, los llenamos
      if (rutActual !== rutSinDV) {
        document.querySelector('input#RUT').value = rutSinDV;
      }

      if (dvActual !== dv) {
        document.querySelector('input#DV').value = dv;
      }

      return {
        rutCompleto: rutActual === rutSinDV && dvActual === dv,
        captchaPresente: document.querySelector('input#txt_code').value.length > 0
      };
    }, rutInfo.rutSinDV, rutInfo.dv);

    // Si los campos ya están rellenos, no es necesario rellenarlos de nuevo
    if (!camposActuales.rutCompleto) {
      log('Rellenando campos de RUT y DV...');
      // Limpiar completamente los campos antes de escribir para evitar problemas
      await page.evaluate(() => {
        document.querySelector('input#RUT').value = '';
        document.querySelector('input#DV').value = '';
      });

      // Ahora ingresamos los valores correctos
      await page.type('input#RUT', rutInfo.rutSinDV);
      await page.type('input#DV', rutInfo.dv);

      // Verificamos que se ingresaron correctamente
      const valoresVerificados = await page.evaluate((rutSinDV, dv) => {
        return {
          rutActual: document.querySelector('input#RUT').value,
          dvActual: document.querySelector('input#DV').value
        };
      }, rutInfo.rutSinDV, rutInfo.dv);

      log(`Verificación: RUT ingresado = ${valoresVerificados.rutActual}, DV ingresado = ${valoresVerificados.dvActual}`);

      // Si los valores no coinciden, es probable que haya un problema con la página
      if (valoresVerificados.rutActual !== rutInfo.rutSinDV || valoresVerificados.dvActual !== rutInfo.dv) {
        log('⚠️ Los valores ingresados no coinciden con los esperados. Intentando nuevamente...');

        // Intentar una vez más con JavaScript directo
        await page.evaluate((rutSinDV, dv) => {
          document.querySelector('input#RUT').value = rutSinDV;
          document.querySelector('input#DV').value = dv;
        }, rutInfo.rutSinDV, rutInfo.dv);
      }
    } else {
      log('Campos de RUT y DV ya rellenados.');
    }

    //delay random antes de proceder con el captcha
    await delay(randomDelay(1500, 3000));

    // Procesar captcha con interacción del usuario
    let intentosCaptcha = 0;
    let captchaResuelto = false;
    let captchaCode = '';

    // Variable para almacenar el captcha actual para reutilizarlo
    let captchaActual = await page.evaluate(() => {
      return document.querySelector('input#txt_code').value || '';
    });

    log(`Captcha actual: ${captchaActual.length > 0 ? captchaActual : 'No hay captcha ingresado'}`);

    // Desactivar cualquier dialog handler anterior para evitar problemas
    page.removeAllListeners('dialog');

    while (!captchaResuelto && intentosCaptcha < 3) {
      intentosCaptcha++;

      // Reutilizar el captcha actual si existe, sin preguntar al usuario
      if (captchaActual && captchaActual.length > 0) {
        captchaCode = captchaActual;
        log(`Reutilizando captcha existente: ${captchaCode}`);
      } else {
        // Obtener la imagen del captcha como base64
        const captchaImgBase64 = await page.evaluate(async () => {
          const img = document.querySelector('#imgcapt');
          if (!img) return null;

          // Crear un canvas para convertir la imagen a base64
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');

          // Esperar a que la imagen se cargue completamente
          if (!img.complete) {
            await new Promise((resolve) => {
              img.onload = resolve;
              img.onerror = resolve;
            });
          }

          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;

          // Dibujar la imagen en el canvas
          ctx.drawImage(img, 0, 0);

          // Convertir a base64
          try {
            return canvas.toDataURL('image/png');
          } catch (e) {
            console.error('Error convirtiendo imagen a base64:', e);
            return null;
          }
        });

        if (!captchaImgBase64) {
          log('No se pudo encontrar o convertir la imagen del captcha');
          result.error = 'No se pudo encontrar la imagen del captcha';
          result.validacionSII = 'ERROR!';
          return result;
        }

        // SOCKET.IO MODE: Solicitar captcha via web
        if (socketClient && socketClient.connected) {
          log('📸 Solicitando captcha via Socket.IO...');
          captchaCode = await askCaptchaViaSocket(captchaImgBase64);
        } else {
          // TERMINAL MODE: Mostrar en ventana separada
          // Mostrar la imagen del captcha en la ventana de captcha
          await captchaPage.evaluate((captchaImgBase64) => {
            document.body.innerHTML = `
              <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; background-color: #f0f0f0;">
                <h3 style="margin-bottom: 10px;">Captcha SII</h3>
                <img src="${captchaImgBase64}" style="border: 2px solid #333; margin-bottom: 10px;" alt="Captcha">
                <p style="font-size: 14px; color: #333;">Por favor ingrese este código en la consola</p>
              </div>
            `;
          }, captchaImgBase64);

          // Traer la ventana del captcha al frente
          await captchaPage.bringToFront();

          // Solicitar al usuario que escriba el captcha
          log('\n=== CAPTCHA SII ===');
          log('Por favor, mira la ventana pequeña del captcha y escribe el código:');
          captchaCode = await askQuestion('Ingresa el código captcha que ves en la imagen: ');

          // Volver a la página principal
          await page.bringToFront();
        }

        // Ingresar el captcha
        await page.evaluate((code) => {
          document.querySelector('input#txt_code').value = '';
        }, '');
        await page.type('input#txt_code', captchaCode.toUpperCase());

        // Actualizar el captcha actual para el próximo intento
        captchaActual = captchaCode.toUpperCase();
      }

      // Establecer listeners para detectar alertas antes de hacer clic
      await page.evaluate(() => {
        window.hasAlert = false;
        window.alertMessage = '';
      });

      // Variable para controlar si ya se detectó una alerta
      let alertaDetectada = false;
      let mensajeAlerta = '';

      // Configurar un listener único para diálogos
      const dialogHandler = async (dialog) => {
        try {
          // Si ya se detectó una alerta, no hacer nada más
          if (alertaDetectada) return;

          alertaDetectada = true;
          mensajeAlerta = dialog.message();
          log(`Alert detectado via dialog event: ${mensajeAlerta}`);

          // Solo aceptar el diálogo si no ha sido manejado
          await dialog.accept().catch(err => {
            log("Error al aceptar diálogo (probablemente ya manejado): " + err.message);
          });
        } catch (e) {
          log("Error en dialogHandler: " + e.message);
        }
      };

      // Remover cualquier handler anterior y agregar el nuevo
      page.removeAllListeners('dialog');
      page.on('dialog', dialogHandler);

      // Hacer clic en el botón de consulta
      try {
        await delay(randomDelay(100, 1000)); //random delay antes de hacer post
        await Promise.all([
          page.click('input[name="ACEPTAR"]'),
          // Esperar a cualquiera de estas condiciones:
          Promise.race([
            // Alerta detectada vía JavaScript
            page.waitForFunction(() => window.hasAlert, { timeout: 5000 }).catch(() => null),
            // Cambio de página (navegación exitosa)
            page.waitForNavigation({ timeout: 10000 }).catch(() => null),
            // O bien, esperar a que aparezcan los resultados
            page.waitForFunction(
              () => document.querySelector('div[style*="float:left;line-height:18px; width:780px"]'),
              { timeout: 5000 }
            ).catch(() => null)
          ])
        ]);

        // Dar un poco de tiempo para que se procese cualquier alerta
        await delay(1000);
      } catch (e) {
        log('Error al hacer clic o esperar resultado: ' + e.message);
      }

      // Si todavía no se detectó ninguna alerta vía dialog event, verificar vía JavaScript
      if (!alertaDetectada) {
        const alertInfo = await page.evaluate(() => {
          return {
            hasAlert: window.hasAlert || false,
            message: window.alertMessage || ''
          };
        });

        if (alertInfo.hasAlert) {
          alertaDetectada = true;
          mensajeAlerta = alertInfo.message;
          log(`Alert detectado vía JavaScript: ${mensajeAlerta}`);
        }
      }

      // Eliminar el listener para evitar duplicados
      page.removeAllListeners('dialog');

      // Procesar la alerta si se detectó
      if (alertaDetectada) {
        log(`Procesando alerta: "${mensajeAlerta}"`);

        // Manejar el caso específico de "RUT incorrecto según Módulo 11"
        if (mensajeAlerta.includes('incorrecto') &&
            (mensajeAlerta.includes('dulo 11') || mensajeAlerta.includes('M') || mensajeAlerta.toLowerCase().includes('modulo'))) {
          log('🚫 RUT incorrecto según Módulo 11 detectado');
          result.error = 'RUT incorrecto según Módulo 11';
          result.validacionSII = 'ERROR!';
          result.observaciones = 'RUT inválido según SII';
          return result;
        }
        else if (mensajeAlerta.includes('verificaci') ||
                mensajeAlerta.includes('captcha') ||
                mensajeAlerta.includes('Codigo') ||
                mensajeAlerta.includes('Código') ||
                mensajeAlerta.includes('expirado')) {
          log('Captcha incorrecto o expirado. Solicitando nuevo captcha...');

          // Marcar como nulo el captcha actual para solicitar uno nuevo
          captchaActual = '';

          // Refrescar el captcha
          try {
            await page.click('input[value="Refrescar"]').catch(e => {
              log("Error al hacer clic en Refrescar: " + e.message);
            });
            await delay(1000); // Esperar a que se cargue el nuevo captcha
          } catch (e) {
            log('Error al refrescar captcha: ' + e.message);
            // Intentar recargar la página si hay problemas
            await page.reload({ waitUntil: 'networkidle2' }).catch(e => {
              log("Error al recargar la página: " + e.message);
            });
            await delay(2000);
          }

          continue; // Intentar de nuevo con un nuevo captcha
        } else if (mensajeAlerta.includes('Ingrese un RUT')) {
          result.error = `Error: ${mensajeAlerta}`;
          result.validacionSII = 'ERROR!';
          return result;
        } else if (mensajeAlerta.includes('Error Interno')) {
            log('⚠️ Error interno del SII detectado. Recargando página y reintentando...');

            // Marcar como nulo el captcha actual para solicitar uno nuevo
            captchaActual = '';

            // Recargar la página completamente
            try {
            await page.goto('https://zeus.sii.cl/cvc/stc/stc.html', {
                waitUntil: 'networkidle2',
                timeout: 30000
            });
            await delay(2000); // Esperar a que la página esté completamente cargada
            } catch (e) {
            log('Error al recargar la página del SII: ' + e.message);
            }

            continue; // Intentar de nuevo con la página recargada
        } else {
          // Otro tipo de alerta no manejada específicamente
          log(`Alerta no reconocida: ${mensajeAlerta}`);
          result.error = `Alerta SII: ${mensajeAlerta}`;
          result.validacionSII = 'ERROR!';
          return result;
        }
      }

      // Verificar si estamos en la página de resultados
      const hayResultados = await page.evaluate(() => {
        return !!document.querySelector('div[style*="float:left;line-height:18px; width:780px"]');
      });

      if (hayResultados) {
        captchaResuelto = true;
        log('✅ Captcha resuelto correctamente. Resultados encontrados.');
      } else {
        // Verificar si ha habido una navegación exitosa
        const newUrl = page.url();
        if (newUrl !== 'https://zeus.sii.cl/cvc/stc/stc.html') {
          // Estamos en una nueva página, posiblemente la de resultados
          captchaResuelto = true;
          log('✅ Captcha resuelto correctamente. Navegación exitosa.');
        } else {
          log('No se detectaron resultados ni navegación. Verificando...');

          // Esperar un momento más para asegurarnos de que la página se cargó completamente
          await delay(2000);

          // Verificar nuevamente si hay resultados
          const checkResultados = await page.evaluate(() => {
            return !!document.querySelector('div[style*="float:left;line-height:18px; width:780px"]');
          });

          if (checkResultados) {
            captchaResuelto = true;
            log('✅ Captcha resuelto correctamente (verificación tardía).');
          } else {
            // Si aún no hay resultados, probablemente hay algún problema
            log('❌ No se encontraron resultados. Intentando de nuevo...');
            // Marcar el captcha como inválido para pedir uno nuevo
            captchaActual = '';
            continue;
          }
        }
      }
    }

    if (!captchaResuelto) {
      result.error = 'No se pudo resolver el captcha después de 3 intentos';
      result.validacionSII = 'ERROR!';
      return result;
    }

    // Extraer la razón social
    const razonSocial = await page.evaluate(() => {
      const divRazonSocial = document.querySelector('div[style*="float:left;line-height:18px; width:780px"]');
      return divRazonSocial ? divRazonSocial.textContent.trim() : '';
    });

    result.razonSocialObtenida = razonSocial;

    // Extraer TODAS las actividades económicas
    const actividades = await page.evaluate(() => {
      const tablas = document.querySelectorAll('table.tabla');
      let tabla;

      // Encontrar la tabla con las actividades (normalmente es la primera tabla)
      for (const t of tablas) {
        const primeraFila = t.querySelector('tr');
        if (primeraFila && primeraFila.textContent.includes('Actividades')) {
          tabla = t;
          break;
        }
      }

      if (!tabla) return [];

      const filas = tabla.querySelectorAll('tr');
      const actividadesArray = [];

      // Empezar desde 1 para saltar el encabezado
      for (let i = 1; i < filas.length; i++) {
        const celdas = filas[i].querySelectorAll('td');
        if (celdas.length >= 1) {
          const actividad = celdas[0].textContent.trim();
          if (actividad && actividad !== '') {
            actividadesArray.push(actividad);
          }
        }
      }

      return actividadesArray;
    });

    result.rubrosSII = actividades;

    if (actividades.length > 0) {
      result.validacionSII = 'P';
      log(`✅ Se encontraron ${actividades.length} actividades económicas en el SII`);
    } else {
      result.validacionSII = 'ERROR!';
      result.observaciones = 'No se encontraron actividades económicas en el SII';
    }

    return result;
  } catch (error) {
    log(`Error consultando SII para RUT ${rutInfo.rutFormateado}: ${error.message}`);
    result.error = error.message;
    result.validacionSII = 'ERROR!';
    return result;
  }
}

// Función para tomar captura de pantalla del SII
async function capturarSII(page, libro, rut, razonSocial, directorioSalida) {
  try {
    const nombreArchivo = getNombreArchivoSeguro(libro, rut, razonSocial);
    const rutaArchivo = path.join(directorioSalida, nombreArchivo);

    await page.screenshot({ path: rutaArchivo, fullPage: true });
    log(`✅ Captura de SII guardada en: ${rutaArchivo}`);
    return true;
  } catch (error) {
    log('Error capturando pantalla de SII: ' + error.message);
    return false;
  }
}

// Función para procesar solo las consultas al SII
async function procesarConsultasSII(registros, resultadosSIIDir) {
  log('\n===== Procesamiento de consultas SII =====');

  // Lanzamos dos navegadores:
  // 1. Uno para el SII (en modo headless)
  // 2. Otro pequeño solo para mostrar el captcha (visible) - SOLO EN MODO TERMINAL
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    defaultViewport: null
  });

  const page = await browser.newPage();

  // Crear una ventana separada para el captcha SOLO si NO estamos en modo Socket.IO
  let captchaBrowser = null;
  let captchaPage = null;

  if (!socketClient || !socketClient.connected) {
    captchaBrowser = await puppeteer.launch({
      headless: false,
      args: ['--window-size=420,440', '--window-position=50,50'],
      defaultViewport: { width: 400, height: 350 }
    });

    captchaPage = await captchaBrowser.newPage();
    await captchaPage.setContent(`
      <html>
        <head>
          <title>Captcha SII</title>
          <style>
            body {
              font-family: Arial, sans-serif;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              height: 100vh;
              margin: 0;
              background-color: #f0f0f0;
            }
            h3 {
              margin-bottom: 10px;
            }
            img {
              border: 2px solid #333;
              margin: 10px 0;
            }
            p {
              font-size: 14px;
              color: #333;
              text-align: center;
            }
          </style>
        </head>
        <body>
          <h3>Ventana de Captcha SII</h3>
          <p>Aquí se mostrará el captcha cuando sea necesario</p>
        </body>
      </html>
    `);
  }

  // Configuramos el navegador principal para mejorar la detección de alertas
  await page.evaluateOnNewDocument(() => {
    window.hasAlert = false;
    window.alertMessage = '';

    // Sobrescribir la función de alerta nativa
    window.originalAlert = window.alert;
    window.alert = function(message) {
      console.log('Alert detectado:', message);
      window.hasAlert = true;
      window.alertMessage = message;
      return window.originalAlert.apply(this, arguments);
    };
  });

  // Habilitamos la caché para mejorar el rendimiento y evitar recargas
  await page.setCacheEnabled(true);

  const resultados = [];

  // Agrupar registros por RUT para procesar cada RUT único una sola vez
  const registrosPorRUT = new Map();

  registros.forEach(registro => {
    const rut = registro.RUT;
    if (!registrosPorRUT.has(rut)) {
      registrosPorRUT.set(rut, {
        ...registro,
        rubrosEsperados: []
      });
    }

    // Agregar el rubro esperado al array
    if (registro['Rubro Esperado']) {
      registrosPorRUT.get(rut).rubrosEsperados.push(registro['Rubro Esperado']);
    }
  });

  const rutsUnicos = Array.from(registrosPorRUT.values());
  log(`Se encontraron ${rutsUnicos.length} RUTs únicos para procesar`);

  try {
    for (let i = 0; i < rutsUnicos.length; i++) {
      const registro = rutsUnicos[i];
      log(`\n💰 Procesando SII ${i+1}/${rutsUnicos.length}: ${registro.RUT} - ${registro['Razón Social Esperada']}`);
      log(`   Rubros esperados: ${registro.rubrosEsperados.length}`);

      // Emitir progreso via Socket.IO
      if (socketClient && socketClient.connected) {
        socketClient.emit('progress', {
          current: i + 1,
          total: rutsUnicos.length,
          percentage: Math.round(((i + 1) / rutsUnicos.length) * 100),
          currentRUT: registro.RUT,
          razonSocial: registro['Razón Social Esperada']
        });
      }

      // Validar y formatear el RUT
      const rutInfo = validarFormatearRut(registro.RUT);

      // Si el RUT no es válido según el algoritmo, marcarlo y continuar
      if (!rutInfo.isValid) {
        log(`❌ RUT inválido según algoritmo: ${registro.RUT}`);

        // Crear resultados para cada rubro esperado
        for (const rubroEsperado of registro.rubrosEsperados) {
          const resultado = {
            Libro: registro.Libro || 'Sin Libro',
            RUT: registro.RUT,
            'Razón Social Esperada': registro['Razón Social Esperada'],
            'Razón Social Obtenida': 'N/A',
            'V° RS': 'N/A',
            'Rubro Esperado': rubroEsperado,
            rubrosSII: [],
            'V° SII': 'ERROR!',
            'Observaciones': 'RUT inválido según algoritmo'
          };

          resultados.push(resultado);
        }

        // Si no hay rubros esperados, crear al menos un resultado
        if (registro.rubrosEsperados.length === 0) {
          const resultado = {
            Libro: registro.Libro || 'Sin Libro',
            RUT: registro.RUT,
            'Razón Social Esperada': registro['Razón Social Esperada'],
            'Razón Social Obtenida': 'N/A',
            'V° RS': 'N/A',
            'Rubro Esperado': '',
            rubrosSII: [],
            'V° SII': 'ERROR!',
            'Observaciones': 'RUT inválido según algoritmo'
          };

          resultados.push(resultado);
        }

        // Guardar resultados parciales en Excel
        await guardarResultadosExcel(resultados, path.join(path.dirname(resultadosSIIDir), 'Verificación SII.xlsx'));

        continue;
      }

      // Consultar SII utilizando la ventana específica para el captcha (o null si Socket.IO)
      const resultadoSII = await consultarSII(page, rutInfo, captchaPage);

      // Comparar la razón social esperada con la obtenida
      const razonSocialEsperada = registro['Razón Social Esperada'].toLowerCase().trim();
      const razonSocialObtenida = resultadoSII.razonSocialObtenida.toLowerCase().trim();

      // Verificar si las razones sociales coinciden
      const razonesCoinciden = razonSocialEsperada === razonSocialObtenida;
      const vRS = razonesCoinciden ? 'SÍ' : 'NO';

      // Crear resultados para cada rubro esperado
      for (const rubroEsperado of registro.rubrosEsperados) {
        const resultado = {
          Libro: registro.Libro || 'Sin Libro',
          RUT: registro.RUT,
          'Razón Social Esperada': registro['Razón Social Esperada'],
          'Razón Social Obtenida': resultadoSII.razonSocialObtenida,
          'V° RS': vRS,
          'Rubro Esperado': rubroEsperado,
          rubrosSII: resultadoSII.rubrosSII,
          'V° SII': resultadoSII.validacionSII,
          'Observaciones': ''
        };

        // Agregar observaciones
        let observaciones = [];

        if (!razonesCoinciden && resultadoSII.razonSocialObtenida) {
          observaciones.push('Razón Social Esperada no coincide con la obtenida en SII');
        }

        if (resultadoSII.observaciones) {
          observaciones.push(resultadoSII.observaciones);
        }

        if (resultadoSII.error) {
          observaciones.push(resultadoSII.error);
        }

        resultado['Observaciones'] = observaciones.join('; ');

        resultados.push(resultado);
      }

      // Si no hay rubros esperados, crear al menos un resultado
      if (registro.rubrosEsperados.length === 0) {
        const resultado = {
          Libro: registro.Libro || 'Sin Libro',
          RUT: registro.RUT,
          'Razón Social Esperada': registro['Razón Social Esperada'],
          'Razón Social Obtenida': resultadoSII.razonSocialObtenida,
          'V° RS': vRS,
          'Rubro Esperado': '',
          rubrosSII: resultadoSII.rubrosSII,
          'V° SII': resultadoSII.validacionSII,
          'Observaciones': ''
        };

        // Agregar observaciones
        let observaciones = [];

        if (!razonesCoinciden && resultadoSII.razonSocialObtenida) {
          observaciones.push('Razón Social Esperada no coincide con la obtenida en SII');
        }

        if (resultadoSII.observaciones) {
          observaciones.push(resultadoSII.observaciones);
        }

        if (resultadoSII.error) {
          observaciones.push(resultadoSII.error);
        }

        resultado['Observaciones'] = observaciones.join('; ');

        resultados.push(resultado);
      }

      // Capturar pantalla del SII solo si no hubo error
      if (resultadoSII.validacionSII !== 'ERROR!') {
        await capturarSII(page, registro.Libro || 'Sin Libro', rutInfo.rutFormateado, registro['Razón Social Esperada'], resultadosSIIDir);
      }

      // Guardar resultados parciales en Excel periódicamente
      if ((i + 1) % 5 === 0 || i === rutsUnicos.length - 1) {
        await guardarResultadosExcel(resultados, path.join(path.dirname(resultadosSIIDir), 'Verificación SII.xlsx'));
      }

      log(`✅ SII ${i+1}/${rutsUnicos.length} procesado correctamente`);
      log(`   Razón Social: ${resultadoSII.razonSocialObtenida}`);
      log(`   Rubros SII encontrados: ${resultadoSII.rubrosSII.length}`);

      // Pequeña pausa entre consultas para evitar sobrecarga
      if (i < rutsUnicos.length - 1) {
        log('Pausa breve antes de la siguiente consulta...');
        await delay(1000);
      }

      // Usar el historial del navegador para volver a la página de consulta inicial
      try {
        if (i < rutsUnicos.length - 1) {
          // Verificar si estamos en la página de resultados
          const enPaginaResultados = await page.evaluate(() => {
            return !!document.querySelector('div[style*="float:left;line-height:18px; width:780px"]');
          });

          if (enPaginaResultados) {
            // Intenta volver usando el historial primero
            log('Volviendo a la página de consulta usando el historial...');
            await page.evaluate(() => {
              window.history.back();
            });

            // Esperar a que se cargue la página
            await page.waitForFunction(
              () => document.querySelector('input#RUT'),
              { timeout: 5000 }
            ).catch(async () => {
              // Si falla, recargamos la página completa
              log('No se pudo volver con el historial, recargando página...');
              await page.goto('https://zeus.sii.cl/cvc/stc/stc.html', {
                waitUntil: 'networkidle2',
                timeout: 30000
              });
            });
          }
        }
      } catch (e) {
        log('Error al navegar de vuelta a la página de consulta: ' + e.message);
        // En caso de error, cargamos la página desde cero
        await page.goto('https://zeus.sii.cl/cvc/stc/stc.html', {
          waitUntil: 'networkidle2',
          timeout: 30000
        });
      }
    }
  } catch (error) {
    log('Error durante el procesamiento de consultas SII: ' + error.message);
  } finally {
    // Cerramos ambos navegadores al finalizar (si existen)
    if (captchaBrowser) {
      await captchaBrowser.close();
    }
    await browser.close();
  }

  log('\n✅ Procesamiento SII completado.');
  log(`📋 Total de resultados generados: ${resultados.length}`);

  return resultados;
}

// Ejecutar el programa
(async () => {
  try {
    log('🔍 Verificador SII con Análisis de Rubros 🔍');
    log('==============================================');

    // Verificar que ExcelJS está instalado
    await verificarInstalacionExcelJS();

    // Obtener argumentos de línea de comandos
    const args = process.argv.slice(2);

    if (args.length < 2) {
      log('Error: Faltan argumentos');
      log('Uso: node puppeteer-script.js <rutaArchivo> <firstRun>');
      process.exit(1);
    }

    const rutaEntrada = args[0];
    const firstRun = args[1] === 'true';

    // Configurar directorios de salida
    let directorioBase = __dirname;

    // Definir rutas para resultados
    const RESULTADOS_SII_DIR = path.join(directorioBase, 'Resultados SII');
    const EXCEL_SALIDA = path.join(directorioBase, 'Verificación SII.xlsx');

    // Crear directorio si no existe
    if (!fs.existsSync(RESULTADOS_SII_DIR)) {
      fs.mkdirSync(RESULTADOS_SII_DIR, { recursive: true });
    }

    log('\n📋 Formato esperado del CSV:');
    log('Columna 1: RUT');
    log('Columna 2: Razón Social Esperada');
    log('Columna 3: Rubro Esperado');
    log('Columna 4: Libro (opcional)');
    log('\n💡 Los RUTs pueden repetirse para diferentes rubros esperados');

    // Si es la primera ejecución, ejecutamos el proceso completo
    if (firstRun) {
      await procesarDatos(rutaEntrada, RESULTADOS_SII_DIR, EXCEL_SALIDA);
    } else {
      // Si no es la primera ejecución, verificamos el progreso desde el Excel existente
      if (fs.existsSync(EXCEL_SALIDA)) {
        // Cargar los datos desde el Excel existente
        log('Cargando resultados existentes desde Excel...');
        const { resultados, ultimoRUTProcesadoSII } = await leerResultadosExcel(EXCEL_SALIDA);

        log(`Se encontraron ${resultados.length} registros en el Excel existente.`);

        if (ultimoRUTProcesadoSII) {
          log(`Último RUT procesado: ${ultimoRUTProcesadoSII}`);
        }

        // Continuar con los registros pendientes
        log('Continuando con los registros pendientes...');
        const resultadosFinales = await procesarConsultasSII(resultados, RESULTADOS_SII_DIR);

        // Guardar resultados en Excel
        await guardarResultadosExcel(resultadosFinales, EXCEL_SALIDA);

        log('\n===== Proceso continuado completado =====');
        log(`Se procesaron ${resultadosFinales.length} registros.`);
        log(`Los resultados se guardaron en: ${EXCEL_SALIDA}`);
      } else {
        log(`No se encontró el archivo de resultados: ${EXCEL_SALIDA}`);
        log('Ejecutando proceso completo...');
        await procesarDatos(rutaEntrada, RESULTADOS_SII_DIR, EXCEL_SALIDA);
      }
    }

    // Emitir evento de proceso completado
    if (socketClient && socketClient.connected) {
      socketClient.emit('processComplete', {
        success: true,
        message: 'Proceso completado exitosamente'
      });

      // Esperar un momento para que el mensaje se envíe antes de cerrar
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    process.exit(0);
  } catch (error) {
    log('Error en la ejecución del programa: ' + error.message);

    if (socketClient && socketClient.connected) {
      socketClient.emit('processComplete', {
        success: false,
        message: error.message
      });

      // Esperar un momento para que el mensaje se envíe antes de cerrar
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    process.exit(1);
  } finally {
    // Desconectar el socket cliente si existe
    if (socketClient) {
      socketClient.disconnect();
    }
  }
})();
