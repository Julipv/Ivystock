# Changelog

Todos los cambios notables se documentan aqui.

## [1.1.0] - 2026-12-16

### Fiados pendientes en el panel
- El panel principal muestra quiénes deben por compras fiadas, cuánto, desde cuándo (la compra fiada más
  vieja que sigue sin pagar) y cuándo fue su último abono. Primero salen los vencidos y los que vencen pronto.
- Fecha de pago acordada por cliente, opcional: se pone, cambia o quita en la cuenta del cliente (desde el
  panel o desde Clientes). Aviso "Vence en N días" desde 3 días antes, "Vence hoy" y "Vencido hace N días".
- Al pagar toda la deuda, la fecha de pago se borra sola.
- En Clientes, la columna "Debe" muestra el mismo aviso de la fecha de pago.

### Abono al fiar
- En el cobro con "Crédito" aparece "Abona ahora (opcional)": el cliente paga una parte al momento (efectivo,
  transferencia, tarjeta u otro) y el resto queda debiendo. Ejemplo: compra de $100.000, abona $50.000 y queda
  un fiado de $50.000.
- El abono queda en la cuenta del cliente ("Abono al fiar" con el número de la venta), entra al cierre de la caja
  y el comprobante muestra "Abonó" y el saldo pendiente real. También funciona en cajas secundarias sin conexión.

## [1.0.0] - 2026-12-06

Primera versión pública. Reúne todo lo construido en las versiones internas (ver *Historial interno* abajo).

Ivystock es software libre y gratuito bajo la GNU AGPL-3.0 (antes PolyForm Noncommercial).

### Nuevo nombre: Ivystock
El programa se llamaba antes **Inventra**; cambió de nombre porque ya existe otro programa con ese nombre.
Al instalar Ivystock sobre una instalación anterior, el instalador copia la base de datos, los secretos y los
puertos de `C:\ProgramData\Inventra` a `C:\ProgramData\Ivystock`, renombra la base, reemplaza los servicios y
las reglas del firewall y desinstala el programa anterior. La carpeta anterior queda intacta como respaldo, y
si algo falla, el programa anterior sigue funcionando como estaba. La sesión, la configuración y las ventas sin
conexión pendientes de cada caja también pasan al nombre nuevo.

### Qué incluye
- Punto de venta con lector de códigos, carrito, descuentos por producto (en pesos o 5/10/15 %) y cambio
- Medios de pago: efectivo, tarjeta, transferencia, mixto y crédito (fiado) con estado de cuenta y abonos
- Comprobante en tirilla de 80 mm u hoja carta, con logo, numeración consecutiva con prefijo, imprimir y
  guardar como PDF directo (diálogo Guardar de Windows)
- IVA incluido en el precio (0/5/19 %), desglose "Excluido de IVA" / "Base gravada" / "IVA" en el comprobante,
  reporte de IVA por tarifa y opción "No responsable de IVA"
- Envío del comprobante en PDF por correo (opcional): cuenta SMTP del negocio (Gmail, Outlook u otro) con la
  contraseña cifrada, servidor detectado por el dominio, correo de prueba, casilla en el cobro y registro en Auditoría
- Cajas: apertura con monto inicial, cierre con efectivo contado, esperado y diferencia
- Anulaciones y devoluciones parciales o totales con regreso del stock
- Productos con costo, margen, stock mínimo y proveedor; inventario con entradas, salidas, correcciones y
  conteos físicos con aprobación
- Clientes, proveedores, usuarios por rol (administrador, supervisor, cajero, operario…) y auditoría
- Reportes de ventas, productos, ganancia e IVA, exportables a Excel (CSV)
- Varias cajas en la red local: la caja principal se encuentra sola y se empareja con un código de 6 dígitos;
  las cajas secundarias siguen vendiendo sin conexión y sincronizan al volver
- Aviso cuando Windows tiene la red como "Pública" (bloquea la conexión entre cajas), con botón a la
  configuración de red
- Instalador todo en uno para Windows: base de datos y servidor propios como servicios, WebView2 sin conexión,
  respaldo antes de actualizar y vuelta atrás automática; al desinstalar, opción para borrar los datos
- Textos legales (términos, licencia, privacidad) con aceptación en la instalación
- Puertos propios que no chocan con otros programas: servidor 47300 y base de datos 47432 (las instalaciones
  anteriores conservan los suyos), con una lista de puertos que Ivystock nunca toma (SQL Server, MySQL, Docker,
  Escritorio remoto, puertos de desarrollo…) y los que Windows reserva
- Si otro programa ocupa el puerto del servidor o de la base de datos, Ivystock toma el siguiente libre, lo guarda
  y avisa; la app y las cajas secundarias lo siguen solas
- Red › Esta caja: puertos en uso y "Cambiar puerto" para administradores (con aviso y confirmación)
- Búsqueda de cajas más robusta (puerto 41234 compartido) y mensaje claro para escribir la dirección a mano
- Menú lateral: el grupo Admin se puede cerrar aunque estés en una de sus pantallas
- Entrada de mercancía con proveedor (registrado o ninguno) y precio de compra sugerido, con opción de actualizar el costo
- Respaldos desde la app: hacer, copiar a USB y restaurar con doble confirmación; automáticos opcionales cada semana,
  15 días o mes, con aviso al iniciar sesión

## Historial interno

Versiones anteriores a la publicación, usadas solo en pruebas. Se conservan como referencia.

### Interna 1.3 - 2026-12-06

#### Agregado
- Pantalla Clientes: agregar, editar, buscar y ver compras; alta de cliente desde el cobro
- Ventas a crédito (fiado): medio de pago "Crédito", estado de cuenta y abonos; los abonos en efectivo
  entran al cierre de caja
- Numeración consecutiva de comprobantes con prefijo configurable en Empresa (V-1, V-2…)
- Comprobante en hoja carta o tirilla, con imprimir y guardar PDF desde el historial de ventas
- Logo de la empresa en el comprobante
- Descuentos por producto al vender (en pesos o 5/10/15 %)
- Pantalla Proveedores y proveedor por producto
- Costo y stock mínimo por producto; margen en Productos y ganancia en Reportes (los cajeros no ven costos)
- Exportar reportes a Excel (CSV)

#### Cambiado
- Menú agrupado (Vender, Inventario, Análisis, Admin plegado) y encabezado más bajo
- Sin desenfoques ni animación de fondo; la aurora queda solo en Inicio y quieta

### Interna 1.2 - 2026-11-24

#### Agregado
- IVA incluido en el precio (tarifas 0/5/19 %), desglose en el comprobante y reporte de IVA por tarifa;
  opción "No responsable de IVA" en Empresa
- Cajas: apertura con monto inicial, cierre con efectivo contado, esperado y diferencia; vender en la Master
  exige caja abierta (`CASH_SESSION_REQUIRED`)
- Anulación de ventas y devoluciones parciales o totales (ADMIN/SUPERVISOR) con reintegro y regreso del stock
- Pantalla de conteos físicos con aprobación y rechazo
- Inventario por fila con ＋ Entrada, − Salida y ✎ Corregir, con vista previa del stock resultante
- Interruptor "Exigir aprobación de movimientos"; ADMIN y primera carga de un producto se aplican al instante
- Modo sin conexión en cajas secundarias: catálogo local, cola de ventas, entrada sin conexión y
  "Diferencias por revisar" (`NEGATIVE_STOCK`, `OLD_PRICE`, `INACTIVE_PRODUCT`)
- Descubrimiento automático de la Master por UDP 41234 y emparejamiento con código de 6 dígitos
- Instalador NSIS todo en uno: PostgreSQL y servidor propios como servicios de Windows, respaldo antes de
  actualizar y vuelta atrás automática si falla
- Textos legales (términos, licencia, privacidad) con aceptación obligatoria en la instalación
- Inicio de sesión con nombre de usuario
- Rediseño "Aurora" (oscuro por defecto y claro), ayuda "?" en cada pantalla, auditoría agrupada por venta
- Botón *Imprimir* en el comprobante (ancho de 72 mm, para papel térmico de 80 mm)
- `reset-admin.ps1`: recupera un administrador desde la caja principal (requiere ser administrador de Windows)

#### Cambiado
- Las actualizaciones se entregan por canal privado; no hay actualizador automático público
- El instalador incluye WebView2 sin conexión: instala en Windows 10 viejos sin internet (~210 MB)

### Interna 1.1 - 2026-11-14

#### Agregado
- `PATCH /auth/me/password`; logout y cambios de admin (reset, desactivacion, rol) revocan sesiones
- `GET /sales` con paginacion por cursor y filtro `from`/`to`
- `POST /network/sync/queue/process[/:nodeId]`
- Variables `TRUST_PROXY`, `REPORT_TZ`, `ENABLE_SWAGGER`; `/health` devuelve `{ status, database }`
- Scripts `test:unit`, `test:integration` y `seed:reset`

#### Cambiado
- El servidor calcula precios y totales desde `Product.price`; `paid_amount` en efectivo es opcional (`PAID_INSUFFICIENT` si es menor)
- Movimientos: tipos `PURCHASE`, `RETURN`, `LOSS`, `DAMAGE`, `ADJUSTMENT_IN/OUT`; `SALE` manual rechazado (`SALE_VIA_POS`); permisos por rol para WORKER
- Red: nodo `PAUSED` -> `NODE_PAUSED`, tokens MASTER rechazados, heartbeat solo del propio nodo, maximo 200 operaciones por envio, `Sale.nodeId` registra el origen
- Eliminar clientes/proveedores: solo ADMIN/SUPERVISOR; con referencias `409 IN_USE`
- Productos: actualizacion parcial; reportes en `REPORT_TZ`
- Produccion exige `JWT_SECRET` de al menos 32 caracteres sin placeholders
- El seed no modifica una BD con datos; `--reset` reinicia y esta prohibido en produccion

### Interna 1.0 - 2026-09-11

#### Agregado
- Backend completo (Express + Prisma + PostgreSQL):
  - Auth JWT con issuer/audience + bcrypt + rate-limit dedicado en /auth
  - CRUD completo de productos (incluido soft delete y reactivacion)
  - Ventas POS idempotentes con transaccion Serializable
  - Movimientos de inventario con aprobacion (LOSS/DAMAGE/ADJUSTMENT)
  - Conteos fisicos (PhysicalCount + PhysicalCountItem) con auto-ajuste al aprobar
  - Clientes y proveedores
  - Reportes: ventas por dia, top productos, resumen de inventario, stock bajo
  - Auditoria: endpoint `/audit/recent` con union de movimientos y ventas
  - Red de nodos: registro con emision unica de token SHA-256 (`nsk_...`)
  - Sincronizacion: `POST /network/sync/submit` con resultados OK/CONFLICT/ERROR/SKIPPED
  - Swagger UI en `/docs`
  - Logger central con pino + pino-http
  - Seed script (`npm run seed`)
  - Dockerfile + docker-compose para Postgres y backend
  - Integracion con health check `/health` (incluye diagnostico de DB)
- Frontend SvelteKit (SPA) + Tauri:
  - Cliente axios con interceptor JWT y ApiError tipado
  - Stores (auth, user, company, theme, network)
  - Wizard de setup completo (Master / Secondary / Admin / Summary)
  - Paginas funcionales: login, dashboard, products, inventory, pos, sales,
    users, network, reports, settings, company, audit, backup
  - POS con carrito, multiples metodos de pago, calculo de cambio, recibo
  - Gestion de tokens de nodo (registro + rotacion)
  - Temas dark/light
  - Sidebar con filtrado por rol
- CI: GitHub Actions (backend tests + frontend build)
- Documentacion: README, LICENSE, .env.example para backend/frontend/root

#### Seguridad
- Helmet + headers custom (X-Frame-Options, X-Content-Type-Options, Referrer-Policy)
- Validacion de payload en servicios
- Stock nunca negativo (chequeos en repositorio, transacciones Serializable)
- Tokens de nodo hasheados (SHA-256) — texto plano solo en respuesta inicial

#### Notas
- Ver `backend/docs/SYNC_PROTOCOL.md` para detalle del protocolo de sincronizacion.
