import { isDatabaseConnected } from "../../config/database.js";
import { env } from "../../config/env.js";

export interface HealthStatus {
  status: "ok" | "degraded";
  timestamp: string;
  uptime: number;
  environment: string;
  database: "connected" | "disconnected";
}

export function getHealthStatus(): HealthStatus {
  const databaseConnected = isDatabaseConnected();

  return {
    status: databaseConnected ? "ok" : "degraded",
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
    environment: env.NODE_ENV,
    database: databaseConnected ? "connected" : "disconnected",
  };
}
