export interface ScriptedTurn { say?: string; calls?: [string, unknown][]; stop?: string; usage?: Record<string, number> }
export function answerOf(turn: ScriptedTurn, number?: number): string;
export function refusal(status: number, message: string, type?: string): { status: number; body: string };
