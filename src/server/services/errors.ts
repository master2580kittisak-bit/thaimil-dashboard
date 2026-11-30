/** ข้อผิดพลาดที่แสดงข้อความให้ผู้ใช้เห็นได้ */
export class ActionError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}
