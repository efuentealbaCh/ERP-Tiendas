import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

interface ErrorResponseBody {
  statusCode: number;
  timestamp: string;
  path: string;
  method: string;
  message: string | string[];
  error: string;
}

/**
 * Filtro global de errores: normaliza cualquier excepción (HTTP o no) a un
 * mismo formato de respuesta JSON, y evita filtrar detalles internos
 * (stack traces, mensajes de driver de BD, etc.) en errores no controlados.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const isHttpException = exception instanceof HttpException;
    const statusCode = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    const { message, error } = this.buildMessage(exception, isHttpException);

    if (!isHttpException) {
      this.logger.error(
        `Unhandled exception on ${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const body: ErrorResponseBody = {
      statusCode,
      timestamp: new Date().toISOString(),
      path: request.url,
      method: request.method,
      message,
      error,
    };

    response.status(statusCode).json(body);
  }

  private buildMessage(
    exception: unknown,
    isHttpException: boolean,
  ): { message: string | string[]; error: string } {
    if (isHttpException) {
      const response = (exception as HttpException).getResponse();
      if (typeof response === 'string') {
        return { message: response, error: (exception as HttpException).name };
      }
      const body = response as { message?: string | string[]; error?: string };
      return {
        message: body.message ?? (exception as HttpException).message,
        error: body.error ?? (exception as HttpException).name,
      };
    }

    // No exponemos el mensaje real de errores no controlados (ej. de la BD).
    return { message: 'Internal server error', error: 'InternalServerError' };
  }
}
