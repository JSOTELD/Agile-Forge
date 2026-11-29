import { EventEmitter } from 'node:events';

export interface BoardEvent {
  type: string;
  project_id?: string;
  task_id?: string;
  payload?: Record<string, unknown>;
  at: string;
}

export class EventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  public emit(type: string, data: Omit<BoardEvent, 'type' | 'at'> = {}): void {
    const ev: BoardEvent = { type, ...data, at: new Date().toISOString() };
    this.emitter.emit('board', ev);
  }

  public subscribe(listener: (ev: BoardEvent) => void): () => void {
    this.emitter.on('board', listener);
    return () => this.emitter.off('board', listener);
  }
}
