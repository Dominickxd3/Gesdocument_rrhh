import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as sql from 'mssql';

/**
 * Conexión a GesdocumentRRHH (SQL Server de 10.10.1.6). Los datos de conexión salen de servidor/.env
 * (BD_SERVIDOR, BD_PUERTO, BD_NOMBRE, BD_USUARIO, BD_CLAVE), que no se sube a git.
 * Esta aplicación solo usa su propia base: papeletas (DB_GP_Trabajos_TEST) y boletas (BoletaRRHH) no se tocan.
 */
@Injectable()
export class ServicioBaseDatos implements OnModuleDestroy {
  private readonly registro = new Logger('BaseDatos');
  private pool: Promise<sql.ConnectionPool> | null = null;

  constructor(private readonly config: ConfigService) {}

  private conectar(): Promise<sql.ConnectionPool> {
    if (!this.pool) {
      const usuario = this.config.get<string>('BD_USUARIO');
      const clave = this.config.get<string>('BD_CLAVE');
      if (!usuario || !clave) {
        throw new ServiceUnavailableException('Falta configurar BD_USUARIO y BD_CLAVE en servidor/.env');
      }
      const pool = new sql.ConnectionPool({
        server: this.config.get<string>('BD_SERVIDOR', 'localhost'),
        port: Number(this.config.get<string>('BD_PUERTO', '1433')),
        database: this.config.get<string>('BD_NOMBRE', 'GesdocumentRRHH'),
        user: usuario,
        password: clave,
        // Red interna con SQL Server 2014: sin TLS obligatorio y certificado propio del servidor.
        options: { encrypt: false, trustServerCertificate: true, enableArithAbort: true },
        pool: { max: 10, min: 0, idleTimeoutMillis: 30_000 },
        connectionTimeout: 15_000,
        requestTimeout: 120_000, // la sincronización con el ERP puede tardar
      });
      this.pool = pool.connect().catch((error: Error) => {
        this.pool = null; // se reintenta en la siguiente consulta
        this.registro.error(`No se pudo conectar a la base: ${error.message}`);
        throw new ServiceUnavailableException('No se pudo conectar a la base de datos.');
      });
    }
    return this.pool;
  }

  /** Nueva consulta con parámetros (nunca concatenar valores en el SQL). */
  async consulta(): Promise<sql.Request> {
    return (await this.conectar()).request();
  }

  async onModuleDestroy() {
    if (this.pool) await (await this.pool).close().catch(() => undefined);
  }
}
