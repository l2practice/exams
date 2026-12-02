// Cấu hình Firebase Web (khoá apiKey là mã định danh công khai, không phải bí mật;
// việc bảo vệ dữ liệu nằm ở firestore.rules và Authentication).
export const firebaseConfig = {
  apiKey: "AIzaSyBGSAH8PTumv3Acln43exAukE_0iQk16VM",
  authDomain: "exam-registration-2dbda.firebaseapp.com",
  projectId: "exam-registration-2dbda",
  appId: "1:627604192037:web:c34860bbeb2ff7c323f8cc",
};

// Địa chỉ Web App của Apps Script (Deploy → Web app), dùng cho:
//  • "Quên mật khẩu": script đặt mật khẩu mới và gửi mail từ tài khoản chạy script (để trống thì dùng thư đặt lại của Firebase)
//  • "Quét lịch thi từ ảnh": script gọi Gemini bằng khoá giữ kín ở Script Properties
export const scriptUrl = "https://script.google.com/macros/s/AKfycbwpmzZbIFvqqyK9IWDOOiIWBIRB3DmzFSiyrpzMRt_vZvL7gLE_XjYMtmkTB4JSKDTs6Q/exec";

export const resetUrl = scriptUrl;   // tên cũ, giữ để code cũ vẫn chạy
