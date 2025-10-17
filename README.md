# Verificador SII - Interfaz Web

Interfaz web para el script de web scraping del SII (Servicio de Impuestos Internos de Chile) con análisis de rubros.

## Características

- ✅ Interfaz web moderna y responsiva
- ✅ Upload de archivos CSV/Excel mediante drag & drop
- ✅ Comunicación en tiempo real con Socket.IO
- ✅ Barra de progreso animada
- ✅ Logs en tiempo real estilo terminal
- ✅ Modal para ingreso de captcha del SII
- ✅ Descarga de resultados en Excel
- ✅ Compatible con modo terminal (sin interfaz web)

## Requisitos

- Node.js (v14 o superior)
- Dependencias npm (se instalan automáticamente):
  - express
  - socket.io
  - multer
  - cors
  - puppeteer
  - puppeteer-extra
  - puppeteer-extra-plugin-stealth
  - exceljs

## Estructura del proyecto

```
comparador_rubros_sii/
├── server.js                  # Servidor Express con Socket.IO
├── puppeteer-script.js        # Script modificado con emisiones Socket.IO
├── comparador_rubros_sii.js   # Script original (modo terminal)
├── public/
│   ├── index.html            # Interfaz web
│   ├── styles.css            # Estilos
│   └── app.js                # Lógica del cliente
├── uploads/                   # Archivos subidos (se crean automáticamente)
├── Resultados SII/           # Capturas de pantalla (se crean automáticamente)
└── README.md
```

## Instalación

1. **Instalar dependencias:**

```bash
npm install
```

Esto instalará todas las dependencias necesarias:
- express
- socket.io
- socket.io-client (para comunicación entre procesos)
- multer
- cors
- puppeteer-extra
- puppeteer-extra-plugin-stealth
- exceljs

**Nota:** La primera vez que ejecutes puppeteer, descargará automáticamente Chromium. Esto puede tomar unos minutos.

## Uso

### Modo Web (Interfaz)

1. **Iniciar el servidor:**

```bash
node server.js
```

2. **Abrir el navegador:**

Navegar a: `http://localhost:3000`

3. **Usar la interfaz:**

   **Paso 1: Cargar Archivo**
   - Arrastra o selecciona tu archivo CSV/Excel
   - Formato esperado:
     - Columna 1: RUT
     - Columna 2: Razón Social Esperada
     - Columna 3: Rubro Esperado
     - Columna 4: Libro (opcional)

   **Paso 2: Configuración**
   - Selecciona "Primera ejecución" o "Continuar desde última"
   - Haz clic en "Iniciar Proceso"

   **Paso 3: Procesamiento**
   - Observa el progreso en tiempo real
   - Ingresa el captcha cuando se solicite
   - Revisa los logs en la consola integrada

   **Paso 4: Resultados**
   - Descarga el archivo Excel con los resultados
   - Opción para procesar un nuevo archivo

### Modo Terminal (Sin interfaz)

Para usar el script original sin interfaz web:

```bash
node comparador_rubros_sii.js
```

El script te preguntará:
1. Si es la primera ejecución
2. Ruta del archivo de entrada
3. Ruta de salida (opcional)

## Formato del archivo de entrada

### CSV
```csv
RUT,Razón Social,Rubro Esperado,Libro
12345678-9,Empresa Ejemplo S.A.,Comercio al por menor,Libro 1
98765432-1,Otra Empresa Ltda.,Servicios profesionales,Libro 2
```

### Excel
Mismas columnas que el CSV, en la primera hoja del archivo.

**Notas importantes:**
- Los RUTs pueden repetirse para diferentes rubros esperados
- El separador del CSV se detecta automáticamente (, ; |)
- La columna "Libro" es opcional

## Resultados

El script genera:

1. **Archivo Excel:** `Verificación SII.xlsx` con 3 hojas:
   - **Chequeo 0:** Resultados expandidos (un rubro por fila)
   - **Resumen Análisis:** Conteo de coincidencias por RUT
   - **Análisis Detallado:** Desglose de términos coincidentes

2. **Capturas de pantalla:** En la carpeta `Resultados SII/`

## API Endpoints

### POST /api/upload
Sube un archivo CSV o Excel.

**Body:** multipart/form-data con campo `file`

**Respuesta:**
```json
{
  "success": true,
  "filename": "upload_1234567890.csv",
  "originalname": "datos.csv",
  "size": 12345,
  "path": "uploads/upload_1234567890.csv"
}
```

### POST /api/start-process
Inicia el proceso de scraping.

**Body:**
```json
{
  "firstRun": true
}
```

**Respuesta:**
```json
{
  "success": true,
  "message": "Proceso iniciado"
}
```

### GET /api/download/:filename
Descarga un archivo de resultados.

**Ejemplo:** `/api/download/Verificación SII.xlsx`

## Eventos Socket.IO

### Del servidor al cliente

- **connect:** Cliente conectado
- **disconnect:** Cliente desconectado
- **log:** Mensaje de log
  ```javascript
  { message: "Procesando RUT 12345678-9..." }
  ```
- **progress:** Actualización de progreso
  ```javascript
  {
    current: 5,
    total: 20,
    percentage: 25,
    currentRUT: "12345678-9",
    razonSocial: "Empresa S.A."
  }
  ```
- **captchaRequired:** Solicitud de captcha
  ```javascript
  {
    image: "data:image/png;base64,...",
    timestamp: "2025-10-17T10:30:00.000Z"
  }
  ```
- **processComplete:** Proceso finalizado
  ```javascript
  {
    success: true,
    message: "Proceso completado exitosamente"
  }
  ```

### Del cliente al servidor

- **captchaResponse:** Enviar código del captcha
  ```javascript
  { code: "ABC123" }
  ```

## Características del Script

### Validación de RUT
- Valida RUTs usando el algoritmo Módulo 11
- Formatea RUTs con puntos y guión
- Detecta RUTs inválidos automáticamente

### Análisis de Rubros
- Comparación inteligente con múltiples reglas:
  - Coincidencias exactas de palabras
  - Subcadenas parciales
  - Similitud de Levenshtein
  - Análisis de raíces (stemming en español)
  - Palabras cortas con alta similitud

### Manejo de Captcha
- **Modo Web:** Modal interactivo con imagen del captcha
- **Modo Terminal:** Ventana separada con la imagen
- Reutilización de captchas cuando es posible
- 3 intentos automáticos en caso de error

### Gestión de Errores
- RUTs inválidos según Módulo 11
- Captchas incorrectos o expirados
- Errores internos del SII
- Reintentos automáticos

## Puerto del servidor

Por defecto: `3000`

Para cambiar el puerto, usa la variable de entorno:
```bash
PORT=8080 node server.js
```

## Solución de problemas

### El servidor no inicia
- Verifica que el puerto 3000 no esté en uso
- Asegúrate de que todas las dependencias estén instaladas

### No se reciben logs en la interfaz
- Verifica la conexión Socket.IO en el indicador del header
- Revisa la consola del navegador (F12)

### Error al procesar RUTs
- Verifica el formato del archivo CSV/Excel
- Asegúrate de que los RUTs sean válidos
- Revisa los logs en la sección de procesamiento

### Captcha no aparece
- Verifica que la conexión Socket.IO esté activa
- Revisa la consola del navegador para errores
- Verifica que todas las dependencias estén instaladas (especialmente socket.io-client)

## Arquitectura Técnica

### Comunicación entre procesos

El proyecto utiliza una arquitectura de 3 componentes:

1. **Cliente Web (navegador):** Interfaz de usuario que se comunica con el servidor via Socket.IO
2. **Servidor Express:** Gestiona HTTP, Socket.IO y coordina la comunicación
3. **Script Puppeteer:** Proceso hijo que ejecuta el web scraping

```
┌─────────────────┐         ┌─────────────────┐         ┌─────────────────┐
│   Cliente Web   │◄───────►│     Servidor    │◄───────►│    Puppeteer    │
│   (navegador)   │ Socket  │   Express +     │ Socket  │     Script      │
│                 │   .IO   │   Socket.IO     │   .IO   │  (proceso hijo) │
└─────────────────┘         └─────────────────┘         └─────────────────┘
```

**Flujo de eventos:**
1. El cliente web envía eventos al servidor (ej. `captchaResponse`)
2. El servidor reenvía eventos entre el cliente web y el script puppeteer
3. El script puppeteer usa Socket.IO cliente para comunicarse con el servidor
4. El servidor usa `socket.broadcast.emit()` para evitar bucles infinitos

### Corrección del Modal de Captcha

**Problema original:** El modal de captcha no aparecía cuando se ejecutaba el script como proceso hijo porque `global.io` no estaba disponible en el contexto del proceso separado.

**Solución implementada:**
- El script puppeteer ahora usa `socket.io-client` para conectarse al servidor
- El servidor actúa como puente entre el cliente web y el script puppeteer
- Los eventos se reenvían correctamente en ambas direcciones

## Seguridad

- Los archivos subidos se almacenan en `uploads/`
- No se guardan credenciales del SII
- Socket.IO usa conexión segura cuando está disponible
- Validación de tipos de archivo en el servidor

## Contribuciones

Este proyecto es de uso interno. Para reportar bugs o sugerencias, contacta al administrador del sistema.

## Licencia

Uso interno - Todos los derechos reservados

---

**Desarrollado para automatizar la verificación de RUTs y rubros en el SII de Chile**
