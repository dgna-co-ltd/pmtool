# Hướng dẫn sử dụng PMTool

Tài liệu này mô tả các tính năng hiện có của PMTool và cách sử dụng, dành cho người dùng cuối (quản lý dự án, thành viên nhóm). Về kiến trúc kỹ thuật, cách chạy dự án cho mục đích phát triển, xem [README.md](../README.md).

PMTool tổ chức dữ liệu theo 3 cấp: **Tổ chức** (Organization) → **Dự án** (Project) → **Công việc** (Task). Mỗi tổ chức là một không gian làm việc biệt lập hoàn toàn với các tổ chức khác (đa tenant) — dữ liệu của tổ chức này không bao giờ hiển thị cho thành viên của tổ chức khác.

## Mục lục

1. [Bắt đầu: đăng ký và tạo tổ chức](#1-bắt-đầu-đăng-ký-và-tạo-tổ-chức)
2. [Vai trò & phân quyền](#2-vai-trò--phân-quyền)
3. [Quản lý Tổ chức](#3-quản-lý-tổ-chức)
4. [Dự án và công việc (WBS)](#4-dự-án-và-công-việc-wbs)
5. [Quản lý Dự án](#5-quản-lý-dự-án)
6. [Bảng Kanban](#6-bảng-kanban)
7. [Biểu đồ tiến độ (Gantt)](#7-biểu-đồ-tiến-độ-gantt)
8. [Rủi ro & Vấn đề](#8-rủi-ro--vấn-đề)
9. [Điều lệ dự án (Project Charter)](#9-điều-lệ-dự-án-project-charter)
10. [Các bên liên quan (Stakeholder Register)](#10-các-bên-liên-quan-stakeholder-register)
11. [Danh mục tài liệu (Document Registry)](#11-danh-mục-tài-liệu-document-registry)
12. [Artifact: trang HTML/CSS/JS tự viết](#12-artifact-trang-htmlcssjs-tự-viết)
13. [Dashboard tổng quan](#13-dashboard-tổng-quan)
14. [Gamification: điểm, chuỗi ngày, huy hiệu](#14-gamification-điểm-chuỗi-ngày-huy-hiệu)
15. [Trợ lý AI](#15-trợ-lý-ai)
16. [Thông báo Telegram](#16-thông-báo-telegram)
17. [Giao diện: sáng/tối, song ngữ, di động](#17-giao-diện-sángtối-song-ngữ-di-động)
18. [Nhân vật đồng hành](#18-nhân-vật-đồng-hành)
19. [Mốc quan trọng (Milestone)](#19-mốc-quan-trọng-milestone)
20. [Giao phẩm (Deliverable)](#20-giao-phẩm-deliverable)
21. [Phạm vi, WBS và từ điển WBS (PMBOK)](#21-phạm-vi-wbs-và-từ-điển-wbs-pmbok)

---

## 1. Bắt đầu: đăng ký và tạo tổ chức

1. Vào trang chủ, chọn **Đăng ký**, nhập họ tên / email / mật khẩu.
2. Sau khi đăng ký, hệ thống chuyển thẳng đến màn hình **Tạo tổ chức của bạn** — mỗi tổ chức là một không gian làm việc riêng cho công ty/nhóm bạn, đại diện bởi một **slug** (định danh trong URL, ví dụ `cong-ty-abc`).
3. Sau khi tạo tổ chức, bạn vào thẳng **Dashboard** của tổ chức đó với vai trò **Owner**.

Đăng nhập lần sau tại trang **Đăng nhập**; phiên đăng nhập dùng access token (15 phút) tự làm mới qua refresh token (cookie httpOnly, 30 ngày) — không cần đăng nhập lại thường xuyên.

**Ghi nhớ đăng nhập.** Ô **Ghi nhớ đăng nhập** dưới ô mật khẩu được tick sẵn và áp dụng cho cả nút **Tiếp tục với Google**:
- **Có tick:** đóng trình duyệt, mở lại vẫn còn đăng nhập. Phiên kéo dài 30 ngày và tự gia hạn mỗi lần bạn dùng.
- **Bỏ tick** (nên làm trên máy tính dùng chung): **đóng trình duyệt là phải đăng nhập lại**; phiên cũng hết hạn nếu không dùng quá 1 ngày. Lưu ý: nếu trình duyệt bật chế độ "mở lại các tab đã đóng" (Chrome: *Tiếp tục từ nơi bạn đã dừng*), trình duyệt có thể giữ lại phiên — trên máy dùng chung hãy bấm **Đăng xuất** khi xong việc.

**Bắt đầu nhanh.** Trên Dashboard của một tổ chức mới có thẻ **Bắt đầu nhanh** liệt kê 5 bước đầu tiên — tạo dự án, thêm ít nhất 5 công việc, mời một đồng đội, xác định phạm vi/WBS, tạo giao phẩm đầu tiên. Bước nào xong sẽ tự được tích (tính từ dữ liệu thật, không phải tự đánh dấu); bước kế tiếp có nút **Làm tiếp**. Bấm **Ẩn** để tắt (nhớ theo từng tổ chức trên trình duyệt), và thẻ tự biến mất khi xong cả 5 bước.

**Dự án mẫu.** Khi **Tạo dự án** bạn có thể chọn **Bắt đầu từ**: *Dự án trống* hoặc một mẫu — *Dự án phần mềm*, *Tổ chức sự kiện*, *Chiến dịch marketing*. Mẫu tạo sẵn (bằng ngôn ngữ đang dùng): bản nháp **Phạm vi**, cây **WBS** đủ 4 cấp với **từ điển WBS**, các **hoạt động** xếp lịch nối tiếp theo ngày làm việc (bỏ thứ Bảy/Chủ nhật) từ ngày bắt đầu, một **mốc** ở cuối mỗi giai đoạn, **giao phẩm** kèm tiêu chí nghiệm thu, và vài **rủi ro** thường gặp. Toàn bộ chỉ là điểm khởi đầu — sửa, xoá hay thêm tuỳ ý; dự án mới từ mẫu không có cảnh báo nào ở Kiểm tra độ phủ.

Mời thêm thành viên vào tổ chức được thực hiện ở trang **Cài đặt tổ chức** — xem [mục 3](#3-quản-lý-tổ-chức).

**Đăng nhập bằng Google.** Khi quản trị hệ thống đã cấu hình, trang **Đăng nhập** và **Đăng ký** có nút **Tiếp tục với Google**. Bấm nút, chọn tài khoản Google — lần đầu PMTool tự tạo tài khoản (tên và ảnh lấy từ Google, email được coi là đã xác minh, không cần đặt mật khẩu), các lần sau vào thẳng. Nếu email Google trùng với một tài khoản đã đăng ký bằng mật khẩu, hai cách đăng nhập dùng chung **một tài khoản** (không tạo bản trùng, mật khẩu cũ vẫn dùng được). Mở link mời rồi đăng nhập bằng Google sẽ quay lại đúng lời mời. Tài khoản chỉ dùng Google chưa có mật khẩu: muốn đặt, dùng **Quên mật khẩu**; khi **xoá tài khoản/tổ chức** bạn xác nhận bằng cách gõ lại email của mình thay vì mật khẩu.

**Xác minh email.** Sau khi đăng ký, PMTool gửi một email chứa liên kết xác minh (hiệu lực 24 giờ). Trong lúc chưa xác minh bạn thấy một dải nhắc ở đầu trang kèm nút **Gửi lại email**. Khi quản trị hệ thống bật yêu cầu xác minh, tài khoản chưa xác minh sẽ chưa dùng được **trợ lý AI** và **mời thành viên** (hai tính năng dễ bị lạm dụng); mọi thứ khác vẫn dùng bình thường.

**Quên mật khẩu.** Ở trang **Đăng nhập** bấm **Quên mật khẩu?**, nhập email. Hệ thống luôn trả lời giống nhau dù email có tài khoản hay không (để không lộ ai đã đăng ký) và, nếu có, gửi liên kết đặt lại có hiệu lực **60 phút, dùng được một lần**; yêu cầu mới sẽ vô hiệu liên kết cũ. Đặt mật khẩu mới xong, **mọi phiên đăng nhập cũ bị đăng xuất** và email của bạn được coi là đã xác minh.

**Giới hạn để chống lạm dụng.** Đăng nhập sai quá 10 lần trong 15 phút (cùng email + cùng địa chỉ mạng) sẽ bị tạm khoá vài phút; đăng ký, tạo tổ chức, quên mật khẩu, dùng AI cũng có giới hạn tốc độ. Mỗi tài khoản sở hữu tối đa 5 tổ chức, và mỗi tổ chức có hạn mức lượt dùng AI mỗi ngày (mặc định 100, làm mới lúc 00:00 giờ Việt Nam).

## 2. Vai trò & phân quyền

Mỗi thành viên trong một tổ chức có đúng một trong 5 vai trò (RBAC), theo thứ tự quyền giảm dần:

| Vai trò | Mô tả |
|---|---|
| **Owner** | Toàn quyền, người tạo tổ chức mặc định là Owner |
| **Admin** | Toàn quyền quản trị, trừ một số thao tác chỉ Owner mới làm được |
| **PM** (Project Manager) | Quản lý dự án: tạo/sửa dự án, công việc, rủi ro |
| **Member** | Thành viên thực thi: cập nhật công việc được giao, bình luận |
| **Viewer** | Chỉ xem, không chỉnh sửa |

Phân quyền được kiểm tra ở tầng API cho mọi thao tác ghi dữ liệu — ví dụ Member không thể tạo dự án mới, chỉ PM trở lên mới làm được. Giao diện cũng **ẩn hoặc vô hiệu hoá** các nút bạn không có quyền dùng; người chỉ có quyền xem thấy thông báo "Bạn chỉ có quyền xem trong dự án này".

**Bảng quyền chi tiết** (✓ = được, ✗ = không):

| Hành động | Owner | Admin | PM | Member | Viewer |
|---|:-:|:-:|:-:|:-:|:-:|
| Xem dự án, công việc, phạm vi, hoạt động, danh sách thành viên | ✓ | ✓ | ✓ | ✓ | ✓ |
| Tạo/sửa/xoá công việc, bình luận, phụ thuộc, cột Kanban | ✓ | ✓ | ✓ | ✓ | ✗ |
| Rủi ro/vấn đề, tài liệu, artifact | ✓ | ✓ | ✓ | ✓ | ✗ |
| Tạo/sửa/nộp giao phẩm, viết từ điển WBS, dùng trợ lý AI | ✓ | ✓ | ✓ | ✓ | ✗ |
| Sửa điều lệ, sửa phạm vi, quản lý bên liên quan | ✓ | ✓ | ✓ | ✗ | ✗ |
| Nghiệm thu, từ chối hoặc **xoá** giao phẩm | ✓ | ✓ | ✓ | ✗ | ✗ |
| Tạo và sửa dự án | ✓ | ✓ | ✓ | ✗ | ✗ |
| **Phê duyệt** điều lệ và phạm vi | ✓ | ✓ | ✗ | ✗ | ✗ |
| Mời, đổi vai trò (trừ Owner), xoá thành viên; đổi tên tổ chức; xuất dữ liệu tổ chức | ✓ | ✓ | ✗ | ✗ | ✗ |
| Lưu trữ / khôi phục / **xoá** tổ chức; cấp hoặc thu hồi vai trò Owner | ✓ | ✗ | ✗ | ✗ | ✗ |

Lưu ý: **Admin không thể hạ vai trò hoặc xoá Owner**; chỉ Owner mới làm được. Người chưa vào tổ chức không truy cập được bất cứ thứ gì của tổ chức. Bạn chỉ có thể chọn người **trong tổ chức** làm người phụ trách, người hỗ trợ, chủ giao phẩm, chủ rủi ro hay quản lý dự án.

**Vai trò riêng theo từng dự án:** vai trò ở trên là vai trò *mặc định trong toàn tổ chức*, áp dụng cho mọi dự án trừ khi dự án đó gán riêng cho bạn một vai trò khác — xem [mục 5](#5-quản-lý-dự-án) để biết cách gán và ý nghĩa của vai trò riêng này.

## 3. Quản lý Tổ chức

Vào menu bên trái, chọn **Cài đặt tổ chức** (chỉ Owner/Admin thao tác được các mục dưới đây, nhưng ai cũng xem được trang này — thao tác không đủ quyền sẽ báo lỗi rõ ràng thay vì bị ẩn).

- **Thông tin chung**: sửa **Tên tổ chức**, bấm **Lưu**. Nút **Lưu trữ tổ chức** (chỉ Owner) đưa tổ chức vào trạng thái lưu trữ: tổ chức biến mất khỏi danh sách chuyển đổi tổ chức, không tạo được dự án mới hay mời thêm thành viên mới — các thao tác khác (sửa dự án, xoá thành viên, ...) vẫn hoạt động bình thường. Bấm **Bỏ lưu trữ** bất cứ lúc nào để khôi phục lại như cũ.
- **Thành viên**: bảng liệt kê toàn bộ thành viên, đổi vai trò trực tiếp qua ô chọn hoặc **Xoá** khỏi tổ chức. Tổ chức luôn phải còn ít nhất một Owner — hệ thống chặn việc hạ vai trò hoặc xoá Owner cuối cùng.
- **Chuyển quyền Owner**: chỉ Owner mới đổi được vai trò của một thành viên sang **Owner** (đồng sở hữu) hoặc thay đổi/xoá một Owner; Admin thì không. Cần làm việc này trước khi người Owner duy nhất rời tổ chức hoặc xoá tài khoản.
- **Xoá tổ chức** (chỉ Owner): trong thẻ dữ liệu ở cuối trang Cài đặt tổ chức; phải gõ lại slug và nhập mật khẩu; xoá vĩnh viễn toàn bộ dự án và dữ liệu bên trong, không hoàn tác được.
- **Xuất dữ liệu tổ chức** (Owner/Admin): thẻ **Xuất dữ liệu tổ chức** ở cuối trang Cài đặt tổ chức tải toàn bộ dự án, công việc, bình luận, rủi ro, điều lệ, phạm vi, giao phẩm… thành một tệp JSON.
- **Mời thành viên**: nhập **Email** và chọn **Vai trò**, bấm **Gửi lời mời**. PMTool **gửi email mời** tới người được mời (khi hệ thống đã cấu hình gửi email) và luôn hiển thị **liên kết chấp nhận lời mời** để bạn sao chép, gửi thủ công qua kênh khác nếu cần (Slack, Zalo, ...) — liên kết có hiệu lực 7 ngày. Người nhận đăng nhập/đăng ký tài khoản rồi mở liên kết đó để tham gia tổ chức — nếu họ chưa đăng nhập, hệ thống tự đưa họ quay lại đúng liên kết mời sau khi đăng nhập/đăng ký xong, không cần mở lại link.
  - Mời một email **đã là thành viên** sẽ báo lỗi rõ ràng thay vì tạo lời mời trùng — hãy đổi vai trò trực tiếp trong bảng Thành viên ở trên.
  - Mời lại **cùng một email** đang có lời mời chờ sẽ thay thế lời mời cũ (coi như gửi lại/đổi vai trò lời mời), không tạo thêm bản sao.
  - Bấm **Huỷ** trên một lời mời đang chờ để thu hồi — liên kết cũ ngay lập tức không dùng được nữa.

## 4. Dự án và công việc (WBS)

- Từ menu bên trái, chọn **Dự án** để xem danh sách, bấm **Tạo dự án** — nhập **Tên dự án** và **Mã dự án** (chữ hoa + số, ví dụ `WEB`, dùng làm tiền tố cho mã công việc như `WEB-1`, `WEB-2`, ...).
- Mỗi dự án có 12 tab: **Tổng quan** (dashboard), **Công việc** (danh sách WBS), **Bảng** (Kanban), **Tiến độ** (Gantt), **Mốc quan trọng**, **Giao phẩm**, **Rủi ro/Vấn đề**, **Điều lệ**, **Các bên liên quan**, **Tài liệu**, **Artifact**, **Cài đặt**.
- **Giao diện tối giản**: mặc định danh sách chỉ có ô thêm nhanh và các công việc. Nút **Tùy chọn** (biểu tượng thanh trượt) mở ra **Xuất CSV**, **Nhập CSV**, **Tạo công việc bằng AI**, ô tìm kiếm, các bộ lọc, sắp xếp và nhóm; bấm lại để ẩn. Lựa chọn ẩn/hiện được nhớ trên trình duyệt. Khi đang lọc mà đã ẩn bảng tùy chọn, cạnh nút vẫn hiện số kết quả kèm **Xoá bộ lọc**, và nút có chấm báo.
- **Trên điện thoại**: mỗi công việc gọn trong 2 dòng — dòng trên là vòng tròn hoàn thành, tiêu đề (tối đa 2 dòng) và nút **⋯**; dòng dưới là người phụ trách, hạn, % và trạng thái. Nút **⋯** gom các thao tác Đổi tên, Lên/Xuống, Thêm công việc con, Xoá (trên máy tính chúng hiện khi rê chuột). Mã công việc và nút bỏ giao người chỉ hiện trên màn hình rộng hoặc trong trang chi tiết.
- **Thêm nhanh**: ô **Thêm công việc…** nằm ngay đầu danh sách. Gõ tiêu đề rồi nhấn **Enter** là có công việc mới; ô tự xoá trống và giữ con trỏ để gõ tiếp việc sau, nên có thể liệt kê cả loạt việc liền một mạch. Phím **n** (khi không đang gõ chữ) hoặc nút **Thêm công việc** đưa con trỏ về ô này. Các thuộc tính khác (mô tả, độ ưu tiên, ngày, người phụ trách) chỉnh ngay trên dòng hoặc trong trang chi tiết.
- **Thao tác trên từng dòng** (chỉ với người có quyền sửa):
  - Vòng tròn đầu dòng: bấm một lần là **Hoàn thành**, bấm lại là về **Cần làm**. Việc đã xong được gạch ngang.
  - Sửa ngay trên dòng: **người phụ trách** (bấm vào avatar, hoặc vòng tròn nét đứt nếu chưa giao), **hạn** (ô ngày; đỏ khi đã trễ, vàng khi hôm nay hoặc sắp đến hạn), **% hoàn thành** (lưu khi rời ô) và **trạng thái**. Độ ưu tiên không hiện ở danh sách; muốn đổi thì vào trang chi tiết. Người chỉ có quyền xem vẫn thấy avatar, hạn và % ở dạng chỉ đọc.
  - Rê chuột lên dòng (trên điện thoại thì luôn hiện) để thấy 3 nút: ✎ **Đổi tên** (hoặc nhấp đúp vào tên; Enter lưu, Esc huỷ), **+** thêm công việc con ngay dưới dòng (Enter thêm, gõ tiếp được; Esc đóng), và 🗑 **Xoá**. Hộp xác nhận xoá cho biết sẽ mất kèm bao nhiêu công việc con.
  - Mọi thay đổi hiện lên ngay, không chờ máy chủ. Nếu máy chủ từ chối, giá trị cũ tự quay lại kèm thông báo lỗi.
- Mở một công việc để xem chi tiết: có thể **thêm công việc con** (phân cấp cha/con không giới hạn độ sâu — đây là cấu trúc WBS thật sự), thêm **phụ thuộc** (predecessor/successor — hệ thống tự chặn vòng lặp phụ thuộc), gán **người phụ trách** (đúng 1 người chịu trách nhiệm) cùng các **người hỗ trợ** (không giới hạn số lượng), và **bình luận** trao đổi ngay trên công việc.
- Trạng thái công việc: Cần làm → Đang làm → Đang xem xét → Hoàn thành, hoặc Bị chặn.
- **Danh sách công việc**: ô tìm kiếm (không phân biệt dấu — gõ "thiet ke" vẫn ra "Thiết kế"), lọc theo trạng thái / người (gồm **Của tôi**, **Chưa giao**) và **Ẩn việc đã xong**; khi đang lọc, công việc cha của kết quả vẫn hiện để giữ ngữ cảnh. Mỗi dòng cho thấy người phụ trách (+ số người hỗ trợ), hạn (đỏ **Trễ** nếu quá hạn, vàng khi hôm nay/sắp đến), tiến độ %, số công việc con đã xong, và **ô chọn trạng thái ngay trên dòng**. Có thể **sắp xếp** (hạn gần nhất, độ ưu tiên) và **nhóm theo trạng thái**. Trạng thái thu/mở các nhánh được nhớ theo từng dự án (có **Mở tất cả / Thu gọn tất cả**).
- **Chi tiết công việc**: bấm vào tiêu đề để sửa tại chỗ (Enter lưu, Esc huỷ); có ô **Bắt đầu** và **Đến hạn** (ngày bắt đầu không được sau ngày đến hạn); mọi thay đổi tự lưu, hiện ngay và báo "✓ Đã lưu" nhỏ cạnh tiêu đề (chỉ lỗi mới hiện thông báo nổi). Khối **Từ điển WBS** (với gói công việc/giao phẩm) được thu gọn sẵn — bấm tiêu đề để mở. Khối **Công việc con** có vòng tròn đánh dấu xong cho từng việc con và ô thêm nhanh ở cuối danh sách. Trên điện thoại, khối thuộc tính (trạng thái, người phụ trách...) nằm ngay đầu trang. Bình luận hiển thị thời gian tương đối ("3 phút trước", rê chuột để xem giờ đầy đủ) và gửi nhanh bằng **Ctrl+Enter**. Nút **Xoá công việc** nằm cuối trang và luôn hỏi xác nhận. Nút **‹ ›** ở góc trên (hoặc phím **k** / **j**) chuyển sang công việc trước/sau theo thứ tự trong danh sách. Khối **Lịch sử thay đổi** ở cuối liệt kê ai đã sửa gì, từ giá trị nào sang giá trị nào (trạng thái, độ ưu tiên, ngày, % hoàn thành, người phụ trách/hỗ trợ, tiêu đề, mô tả) — lần lưu không thay đổi gì sẽ không tạo dòng lịch sử.

## 5. Quản lý Dự án

Tab **Cài đặt** trong một dự án:

- **Thông tin chung**: sửa tên, mô tả, ngày bắt đầu/kết thúc dự kiến, và **Trạng thái** — chọn **Lưu trữ** trong ô Trạng thái chính là cách lưu trữ dự án (không phải một nút riêng).
- **Vai trò riêng trong dự án**: gán cho một thành viên tổ chức một vai trò *khác* với vai trò mặc định của họ, chỉ áp dụng trong phạm vi dự án này — ví dụ một người là **Member** ở cấp tổ chức nhưng cần làm **PM** trên riêng dự án X, hoặc ngược lại cần hạn chế một **PM** xuống **Viewer** trên một dự án nhạy cảm. Bấm **+ Thêm thành viên**, chọn một thành viên tổ chức (chỉ hiện những người *chưa có* vai trò riêng trên dự án này) và vai trò mong muốn, bấm **Thêm**.
  - Bấm **Xoá** trên một dòng để gỡ vai trò riêng — thành viên đó **không** bị mất quyền truy cập dự án, chỉ quay về dùng vai trò mặc định theo tổ chức như trước.
  - Chỉ Owner/Admin của tổ chức, hoặc người đang có vai trò riêng Owner/Admin trên *chính dự án đó*, mới quản lý được danh sách này — đảm bảo một Owner/Admin tổ chức không bao giờ tự khoá mình khỏi việc chỉnh sửa, kể cả khi đã tự hạ vai trò riêng của bản thân trên dự án.

## 6. Bảng Kanban

Tab **Bảng** hiển thị công việc theo cột trạng thái, kéo-thả để chuyển trạng thái (thứ tự và cột được lưu lại ngay, còn nguyên sau khi tải lại trang). Bấm **+ Thêm cột** để tạo cột tuỳ chỉnh ngoài 3 cột mặc định (Việc cần làm / Đang thực hiện / Hoàn thành).

## 7. Biểu đồ tiến độ (Gantt)

Tab **Tiến độ** vẽ toàn bộ công việc của dự án theo ngày bắt đầu/kết thúc trên trục thời gian — công việc chưa đặt ngày sẽ mặc định hiển thị tại ngày tạo. Đặt ngày bắt đầu/kết thúc trong trang chi tiết công việc để biểu đồ phản ánh đúng kế hoạch thực tế.

- **Màu thanh công việc theo trạng thái**: xanh lá (Hoàn thành), xanh dương (Đang làm), vàng (Đang xem xét), đỏ (Bị chặn), xám (Cần làm) — nhất quán với màu trạng thái ở Bảng Kanban và danh sách Công việc.
- **Công việc cha** (có công việc con) hiển thị dạng thanh tổng hợp bao trùm toàn bộ khoảng thời gian của các công việc con. **Công việc mốc** (ngày bắt đầu = ngày kết thúc) hiển thị dạng hình thoi thay vì thanh dài.
- Đường kẻ dọc màu vàng nhạt đánh dấu **hôm nay**; các ngày cuối tuần được tô nền xám nhạt.
- Bấm vào tên một công việc để mở trang chi tiết của nó. Kéo thả một thanh để đổi ngày bắt đầu/kết thúc — hệ thống tự lưu và báo "Đã lưu" ngay dưới thanh công cụ.
- Chọn mức hiển thị **Ngày / Tuần / Tháng** ở góc trên bên phải để thu phóng trục thời gian.
- **Người phụ trách và người hỗ trợ**: mỗi công việc có tối đa 1 người phụ trách — người chịu trách nhiệm chính; những người còn lại là người hỗ trợ. Chọn/đổi ở khối "Người phụ trách" và "Người hỗ trợ" trong trang chi tiết công việc (đổi người phụ trách thì người cũ được gỡ khỏi công việc, thêm lại ở mục hỗ trợ nếu vẫn cần). Nhiệm vụ ngày/tuần và các nhắc việc Telegram chỉ tính cho **người phụ trách**; người hỗ trợ không bị tính trách nhiệm. Công việc cũ có nhiều người được giao đã được chuyển tự động: người được giao sớm nhất thành người phụ trách, những người còn lại thành người hỗ trợ.
- Bảng bên trái chỉ giữ hai cột **Công việc** và **Người phụ trách** — cố tình gọn để nhường chỗ cho biểu đồ; Trạng thái/Độ ưu tiên/Ngày đã có sẵn ngay trên chính thanh công việc (màu sắc, vị trí, độ dài) nên không lặp lại thành cột riêng. Trên màn hình hẹp, bảng tự thu gọn chỉ còn cột tên.
- Cột **Người phụ trách** hiển thị icon nhân vật đồng hành thay vì tên đầy đủ: người phụ trách là icon lớn có viền vàng, người hỗ trợ là icon nhỏ mờ hơn (tối đa 2 icon, thêm "+N" nếu nhiều hơn) — di chuột vào icon để xem tên và vai trò. Các icon nhân vật trên biểu đồ luôn **nhìn theo con trỏ chuột** (trên thiết bị cảm ứng không có con trỏ thì nhìn thẳng). Cách này nhận diện đúng từng người vì mỗi thành viên trong một tổ chức bắt buộc chọn một nhân vật khác nhau (xem mục 18).

## 8. Rủi ro & Vấn đề

Tab **Rủi ro/Vấn đề** là sổ theo dõi rủi ro (Risk) và vấn đề (Issue) của dự án theo chuẩn PMP:

- Khi tạo, nhập **Khả năng xảy ra** và **Mức độ ảnh hưởng** (thang 1–5) — hệ thống tự tính **Mức độ nghiêm trọng = Khả năng × Ảnh hưởng** (tối đa 25), hiển thị ngay trong bảng để ưu tiên xử lý.
- Trạng thái đi theo vòng đời: Đã xác định → Đang phân tích → Đang xử lý → Đã giải quyết/Đã đóng.
- Có thể gán người phụ trách và hạn xử lý cho từng rủi ro/vấn đề.

## 9. Điều lệ dự án (Project Charter)

Tab **Điều lệ** là văn kiện chính thức hoá dự án theo PMBOK — mỗi dự án có đúng một điều lệ:

- Gồm các mục: **Mục đích & lý do** (business case), **Mục tiêu & tiêu chí thành công**, **Phạm vi tổng quát** (trong/ngoài phạm vi), **Các mốc chính** và **Ngân sách** (tóm tắt dạng văn bản), **Giả định**, **Ràng buộc**, **Nhà tài trợ** (Sponsor), **Quản lý dự án được chỉ định**.
- Bấm **Lưu** để lưu nháp — có thể lưu nhiều lần khi soạn thảo dần, không bắt buộc điền đủ ngay từ đầu.
- Bấm **Phê duyệt** để chính thức hoá điều lệ — chỉ Owner/Admin mới phê duyệt được (PM trở lên mới sửa được nội dung).
- **Quan trọng**: nếu sửa lại nội dung sau khi đã phê duyệt, điều lệ tự động quay về trạng thái **Bản nháp** và cần phê duyệt lại — vì bản phê duyệt cũ không còn phản ánh đúng nội dung mới.

## 10. Các bên liên quan (Stakeholder Register)

Tab **Các bên liên quan** là sổ theo dõi và phân tích các bên liên quan của dự án (khách hàng, nhà tài trợ, nhà cung cấp, thành viên nội bộ, ...):

- Mỗi bên liên quan có thể **liên kết với một thành viên trong tổ chức** (nếu là người có tài khoản) hoặc là **bên ngoài** (khách hàng, nhà cung cấp, ... không có tài khoản PMTool) — chỉ cần nhập tên, chức danh, tổ chức, email/điện thoại.
- Đánh giá **Quyền lực** (Influence) và **Mức quan tâm** (Interest) theo 3 mức Thấp/Trung bình/Cao — hệ thống tự vẽ **Ma trận Quyền lực/Mức quan tâm** (Power/Interest Grid), một công cụ phân tích kinh điển của PMBOK, giúp thấy ngay ai cần "Quản lý sát sao" (quyền lực cao + quan tâm cao).
- Theo dõi **mức độ gắn kết hiện tại → mong muốn** theo 5 cấp độ PMBOK: Chưa biết, Phản đối, Trung lập, Ủng hộ, Dẫn dắt.
- Có thể **Sửa** hoặc **Xoá** từng bên liên quan sau khi tạo.

## 11. Danh mục tài liệu (Document Registry)

Tab **Tài liệu** là danh mục các tài liệu của dự án — **không phải nơi tải file lên**, mà là một sổ theo dõi trỏ tới nơi tài liệu thật sự được lưu (Google Drive, SharePoint, ...):

- Mỗi mục gồm: **Tiêu đề**, **Đường dẫn** (bắt buộc — liên kết tới tài liệu thật), **Loại** (Điều lệ/Kế hoạch/Báo cáo/Hợp đồng/Biên bản họp/Thiết kế/Yêu cầu/Khác), **Phiên bản**, **Trạng thái** (Bản nháp/Đang xem xét/Đã phê duyệt/Đã lỗi thời), **Người phụ trách**.
- Bấm vào tiêu đề trong danh sách để mở tài liệu ở tab mới.
- Có thể **Sửa** hoặc **Xoá** từng tài liệu sau khi tạo.

## 12. Artifact: trang HTML/CSS/JS tự viết

Tab **Artifact** cho phép tự viết một trang HTML/CSS/JS và xem nó chạy thật ngay trong trình duyệt — giống tính năng Artifact của Claude:

- Cột trái là ô soạn HTML/CSS/JS (một file duy nhất, CSS/JS viết inline bằng thẻ `<style>`/`<script>`); cột phải là **khung xem trước cập nhật ngay khi gõ**, không cần lưu mới xem được.
- Bấm **Lưu** để lưu vào dự án. Với artifact đã có, có thể **Xoá**.
- Trang xem trước chạy trong một khung **cách ly hoàn toàn** (sandbox): mã JS trong đó không thể đọc cookie, không thể truy cập bất kỳ trang nào khác của PMTool, và không thể gửi yêu cầu mang theo phiên đăng nhập của bạn tới máy chủ — kể cả khi trang đó có lỗi hoặc bị ai đó cố tình viết mã độc. Điều này đã được kiểm chứng trực tiếp (không chỉ trên lý thuyết): thử đọc `document.cookie`, truy cập trang cha, hoặc gọi tới API PMTool từ bên trong artifact đều bị chặn hoàn toàn.
- Vì nội dung có thể chạy JS tự do, tất cả thành viên tổ chức (trừ Viewer) đều tạo/sửa được — giống mức độ mở của Danh mục tài liệu, không phải mức hạn chế như Điều lệ/Các bên liên quan.

## 13. Dashboard tổng quan

- **Dashboard tổ chức** (menu trái): tổng số dự án, số rủi ro/vấn đề đang mở, số công việc quá hạn trên toàn tổ chức, cùng biểu đồ phân bổ dự án/công việc theo trạng thái.
- **Tổng quan dự án** (tab đầu tiên trong một dự án): tỉ lệ hoàn thành, số công việc/rủi ro/vấn đề đang mở của riêng dự án đó, danh sách công việc quá hạn, và **Sơ đồ liên kết PMBOK** (xem mục 21).

## 14. Gamification: điểm, chuỗi ngày, huy hiệu

PMTool thưởng điểm hoạt động để khuyến khích cập nhật tiến độ thường xuyên:

| Hành động | Điểm |
|---|---|
| Tạo công việc mới | +5 |
| Hoàn thành công việc | +10 |

- **Chuỗi ngày (streak):** số ngày liên tiếp có hoạt động ghi điểm, tính theo giờ Việt Nam (UTC+7).
- **Huy hiệu:** Khởi đầu (công việc đầu tiên), Kiên trì 7 ngày, Bền bỉ 30 ngày, Người giải quyết rủi ro (5 rủi ro/vấn đề), Cỗ máy công việc (50 công việc hoàn thành), Đồng đội tích cực (20 bình luận).
- **Bảng xếp hạng** (menu trái): xếp hạng thành viên trong tổ chức theo tổng điểm.

**Nhiệm vụ ngày/tuần** — khối "Nhiệm vụ của tôi" ở đầu trang Bảng xếp hạng, mỗi nhiệm vụ hoàn thành được cộng điểm thưởng đúng một lần cho mỗi ngày/tuần (giờ Việt Nam; tuần tính từ Thứ Hai):

| Nhiệm vụ | Điều kiện | Điểm |
|---|---|---|
| Xong việc hôm nay | Hoàn thành mọi công việc bạn là người phụ trách có hạn chót hôm nay | +15 |
| Xong việc tuần này | Hoàn thành mọi công việc bạn là người phụ trách có hạn chót trong tuần này | +30 |
| Cập nhật tiến độ | Cập nhật **% hoàn thành** của ít nhất 1 công việc hôm nay (ô "% hoàn thành" ở trang chi tiết công việc; thanh tiến độ cũng hiện trên biểu đồ Gantt) | +5 |
| Điểm danh | Đăng nhập trong ngày | +5 |

- Hai nhiệm vụ "Xong việc" chỉ hiện khi bạn có công việc đến hạn trong kỳ đó; điểm thưởng được ghi nhận khi bạn mở trang Bảng xếp hạng lần đầu sau khi đạt đủ điều kiện.
- Đã hoàn thành trong kỳ thì giữ nguyên trạng thái hoàn thành dù sau đó bạn được giao thêm việc mới.

## 15. Trợ lý AI

Trong trang chi tiết công việc, có 3 tính năng AI (dùng Anthropic Claude API):

- **Tóm tắt bằng AI**: tóm tắt nhanh nội dung mô tả + bình luận của công việc.
- **Gợi ý công việc con (AI)**: AI đề xuất danh sách công việc con phù hợp dựa trên tiêu đề/mô tả công việc cha — bạn xem trước và chọn cái nào muốn thêm thật, AI không tự tạo công việc.
- **Tạo công việc bằng AI**: mô tả nhu cầu bằng ngôn ngữ tự nhiên (ví dụ "Tạo 3 công việc để chuẩn bị demo tuần sau"), AI phân tích thành danh sách công việc cụ thể để bạn xác nhận trước khi tạo.

> Cần biến môi trường `ANTHROPIC_API_KEY` ở phía máy chủ. Nếu chưa cấu hình, các nút trên vẫn hiển thị nhưng khi bấm sẽ báo lỗi rõ ràng thay vì tạo dữ liệu sai.

## 16. Thông báo Telegram

Vào **Cài đặt** (bấm avatar ở góc phải trên → Cài đặt) để liên kết tài khoản Telegram cá nhân — đây là cài đặt theo từng người dùng, dùng chung cho mọi tổ chức bạn tham gia, không phải cài đặt riêng theo tổ chức.

1. Bấm **Kết nối Telegram**, hệ thống tạo một liên kết `t.me/...` có hiệu lực 10 phút.
2. Mở liên kết đó trên Telegram, bấm **Start** để hoàn tất liên kết.
3. Sau khi liên kết, bạn sẽ nhận được:
   - Thông báo ngay khi được giao làm **người phụ trách** một công việc.
   - Nhắc nhở hằng ngày lúc 8:00 sáng (giờ Việt Nam) cho các công việc đến hạn trong ngày.
   - Thông báo khi được **mời họp**, khi cuộc họp **đổi giờ** hoặc **bị huỷ**, và **nhắc trước khoảng 15 phút** khi cuộc họp sắp bắt đầu (người đã bấm *Không tham gia* thì không bị nhắc). Xem [mục 37](#37-lịch-họp).
   - **Nhắc cập nhật trạng thái công việc hàng ngày**: một tin nhắn tổng hợp mọi công việc bạn đang được giao mà chưa Hoàn thành, gửi vào giờ bạn tự chọn (mặc định 17:00, bật sẵn khi vừa liên kết). Bấm ô **Nhắc việc mỗi ngày** ngay dưới nút Ngắt kết nối để tắt/bật, và chọn lại giờ gửi ở ô **Gửi lúc**.

Có thể **Ngắt kết nối** bất cứ lúc nào từ cùng trang Cài đặt.

> Cần biến môi trường `TELEGRAM_BOT_TOKEN` (và `TELEGRAM_WEBHOOK_SECRET`, `API_PUBLIC_URL` truy cập công khai qua HTTPS) ở phía máy chủ. Nếu chưa cấu hình, nút Kết nối sẽ báo lỗi rõ ràng thay vì treo hoặc gửi thông báo thất bại âm thầm.

## 17. Giao diện: sáng/tối, song ngữ, di động

- **Chủ đề sáng/tối**: bấm biểu tượng mặt trăng/mặt trời ở thanh trên cùng, lựa chọn được lưu lại cho lần sau.
- **Ngôn ngữ**: chọn Tiếng Việt / English ở góc phải thanh trên cùng, lưu qua cookie nên giữ nguyên khi điều hướng.
- **Di động**: giao diện responsive — menu bên trái chuyển thành drawer trượt ra khi màn hình hẹp.
- **Thu gọn menu trái**: bấm nút mũi tên ở đầu menu bên trái (trang tổ chức, màn hình rộng) để thu menu chỉ còn icon, có thêm khoảng trống cho nội dung chính. Lựa chọn được ghi nhớ trên trình duyệt và giữ nguyên ở lần truy cập sau.

## 18. Nhân vật đồng hành

Ở góc dưới bên trái mọi trang (khi đã đăng nhập), một nhân vật nhỏ theo dõi con trỏ chuột của bạn và phản ứng khi bạn bấm vào ("boop"). Vào **Cài đặt** để chọn nhân vật mình thích trong số 52 nhân vật có sẵn — lựa chọn được lưu theo tài khoản và hiển thị trên mọi trang, mọi tổ chức bạn tham gia. Nhân vật tự ẩn trên màn hình hẹp (điện thoại) và tự tắt hiệu ứng theo dõi con trỏ nếu thiết bị không có chuột, hoặc tắt hiệu ứng chuyển động nếu hệ điều hành đang bật chế độ giảm chuyển động (reduced motion).

**Mỗi nhân vật chỉ thuộc về một người trong cùng tổ chức**: nhân vật của bạn có nhãn **✓ Đang dùng**; nhân vật đã có thành viên khác trong bất kỳ tổ chức nào bạn tham gia chọn thì bị làm mờ, không bấm được và ghi **Đã có người chọn** (rê chuột để xem ai đã chọn) — chọn một nhân vật chưa ai dùng. Nếu người khác vừa chọn trước bạn, hệ thống vẫn báo lỗi và giữ nguyên lựa chọn cũ. Quy tắc này áp dụng theo từng tổ chức (không phải toàn hệ thống), nên nhân vật vẫn có thể trùng giữa hai người ở hai tổ chức khác nhau không liên quan.

## 19. Mốc quan trọng (Milestone)

Tab **Mốc quan trọng** liệt kê các cột mốc của dự án theo ngày đến hạn.

- **Mốc thực chất là một công việc được đánh dấu "Là mốc quan trọng"** — nên mở mốc ra là trang chi tiết công việc quen thuộc: có người phụ trách/hỗ trợ, phụ thuộc, bình luận, và xuất hiện trên biểu đồ Tiến độ dưới dạng hình thoi. Mốc không có thời lượng: ngày bắt đầu luôn trùng ngày đến hạn (đổi ngày đến hạn thì ngày bắt đầu đi theo).
- Bấm **Thêm mốc**, nhập tên và ngày đến hạn (bắt buộc), có thể chọn người phụ trách. Cũng có thể biến một công việc có sẵn thành mốc bằng ô **Là mốc quan trọng** ở trang chi tiết công việc (cần đã có ngày đến hạn).
- Mỗi mốc hiển thị: ngày đến hạn, người phụ trách, trạng thái, nhãn **Trễ hạn** nếu quá hạn mà chưa hoàn thành, và tiến độ **giao phẩm đã nghiệm thu / tổng** gắn với mốc. Nút **+ Giao phẩm** thêm nhanh một giao phẩm đã gắn sẵn vào mốc đó.

## 20. Giao phẩm (Deliverable)

Tab **Giao phẩm** theo dõi các sản phẩm bàn giao của dự án và việc nghiệm thu chúng.

- Mỗi giao phẩm có: **tên**, **tiêu chí nghiệm thu**, công việc/mốc liên quan (tuỳ chọn, phải thuộc cùng dự án), người phụ trách, hạn giao, đường dẫn tới sản phẩm thật, mô tả.
- **Vòng đời**: Kế hoạch → Đang làm → **Đã nộp** → **Đã nghiệm thu** hoặc **Bị từ chối**. Thành viên (Member trở lên) tạo, sửa và bấm **Nộp**. Chỉ **PM/Admin/Owner** được **Nghiệm thu**, **Từ chối** hoặc **Xoá** (xoá làm mất dấu vết nghiệm thu) — từ chối bắt buộc nhập lý do, hiển thị ngay dưới tên giao phẩm. Bị từ chối thì làm lại rồi **Nộp** lại.
- Hệ thống lưu ai nghiệm thu và khi nào. **Sửa nội dung** (tên, mô tả, tiêu chí, đường dẫn) của giao phẩm đã nộp/nghiệm thu/từ chối sẽ rút lại việc nộp và nghiệm thu, giao phẩm quay về "Đang làm" — vì bản nghiệm thu cũ không còn đúng với nội dung mới (giống cách Điều lệ dự án hoạt động). Đổi người phụ trách, hạn hay công việc liên quan thì không ảnh hưởng.
- Mọi thay đổi được ghi vào dòng hoạt động của tổ chức.

## 21. Phạm vi, WBS và từ điển WBS (PMBOK)

PMTool áp dụng chuỗi quản lý phạm vi của PMBOK. Mỗi khái niệm có một chỗ riêng và liên kết với nhau:

| Khái niệm PMBOK | Ý nghĩa | Ở đâu trong PMTool |
|---|---|---|
| Điều lệ dự án | Cho phép dự án tồn tại, mục tiêu cấp cao | Tab **Điều lệ** |
| **Phạm vi dự án** (Scope Statement) | Trong/ngoài phạm vi, giao phẩm chính, tiêu chí nghiệm thu, giả định, ràng buộc | Tab **Phạm vi** |
| **WBS** | Phân rã phạm vi theo giao phẩm: Giai đoạn › Giao phẩm › Gói công việc › Hoạt động | Tab **WBS** (và mỗi công việc có **Cấp WBS**) |
| **Từ điển WBS** | Mô tả chi tiết từng phần tử: phạm vi, tiêu chí nghiệm thu, giả định, ràng buộc, nguồn lực, chất lượng, chi phí | Bảng bên phải tab **WBS**, và trang chi tiết của Giao phẩm/Gói công việc |
| **Hoạt động** (Activity) | Công việc cụ thể, xếp lịch được, thuộc một gói công việc | Công việc cấp *Hoạt động*; phụ thuộc, người phụ trách, Tiến độ dùng như cũ |
| Mốc | Cột mốc không thời lượng | Công việc đánh dấu "Là mốc" (mục 19) |

**Cấp WBS và quy tắc thứ bậc.** Mỗi công việc có một cấp: *Giai đoạn > Giao phẩm > Gói công việc > Hoạt động*. Mục con phải ở cấp thấp hơn mục cha; hoạt động là mức thấp nhất. Thêm công việc con vào một hoạt động sẽ tự nâng hoạt động đó lên thành gói công việc, nên các thao tác cũ vẫn dùng bình thường. Đổi cấp không hợp lệ (ví dụ đưa gói công việc lên cao hơn cha của nó) bị từ chối kèm giải thích. Công việc có sẵn được xếp cấp tự động: công việc gốc có con là Giai đoạn, còn lại là Hoạt động — hãy chỉnh lại cho đúng cấu trúc thực tế.

**Mã WBS** (1, 1.2, 1.2.3…) tự sinh theo thứ tự anh em, không lưu nên luôn đúng sau khi kéo thả sắp xếp lại.

**Tab Phạm vi.** Giống Điều lệ: PM trở lên soạn/sửa, còn **Phê duyệt phạm vi** chỉ Owner/Admin (người soạn và người duyệt tách nhau); sửa một bản đã duyệt sẽ đưa về Bản nháp (vì chữ ký cũ không còn đúng nội dung mới).

**Sắp xếp bằng kéo thả** (tab WBS và danh sách Công việc, Member trở lên): kéo một dòng rồi thả vào **mép trên** hoặc **mép dưới** của dòng khác để đặt ngay cạnh nó, thả vào **giữa** để đưa nó vào trong dòng đó (thành công việc con). Đường kẻ hoặc khung sáng cho biết sẽ rơi ở đâu; vị trí không hợp lệ (vào chính nó hay con cháu của nó, hoặc làm sai thứ bậc Giai đoạn › Giao phẩm › Gói › Hoạt động) không nhận thả. Thả vào một *hoạt động* thì hoạt động đó thành gói công việc, như khi thêm việc con. Mã WBS tự đánh lại theo thứ tự mới, và thứ tự này cũng là thứ tự ở Gantt và danh sách. Ai không dùng chuột có thể dùng nút **↑ ↓** (và **← →** ở tab WBS để đưa ra ngoài / vào trong mục phía trên) hiện khi rê hoặc focus vào dòng. Ở danh sách Công việc, kéo thả chỉ bật khi **không lọc/tìm kiếm** và đang ở thứ tự **Mặc định** (khi đang lọc hoặc sắp theo hạn, thứ tự chỉ là một phần nên không cho kéo).

**Đổi cấp WBS hàng loạt** (tab WBS, Member trở lên) — để đưa dữ liệu cũ về đúng cấu trúc:
- **Gán cấp theo độ sâu**: gốc = Giai đoạn, cấp 2 = Giao phẩm, cấp 3 = Gói công việc, mục cuối mỗi nhánh = Hoạt động. Hộp thoại **xem trước** số lượng ở từng cấp rồi mới áp dụng; nhánh sâu quá 4 cấp được báo lỗi thay vì đoán. Không đụng tới ngày, người phụ trách, trạng thái.
- **Chọn nhiều**: tick các công việc, chọn cấp rồi **Áp dụng**. Hệ thống kiểm tra cả bộ thay đổi cùng lúc (cha phải cao hơn con) — có lỗi thì **không đổi gì** và nêu rõ mục nào sai vì sao.

**Tab WBS.** Cây có mã WBS và nhãn cấp; nút **+** ở mỗi dòng chỉ cho thêm các cấp hợp lệ bên dưới. Chọn một phần tử để viết/sửa từ điển WBS (thành viên trở lên được sửa).

**Sơ đồ liên kết PMBOK (Tổng quan dự án).** Sơ đồ vẽ từ trái sang phải: Điều lệ → Phạm vi → Giai đoạn → Giao phẩm → Gói công việc → Hoạt động → Mốc. Ô có viền đứt màu cam là chỗ còn thiếu; ô xanh là đã hoàn thành/đã duyệt; thanh nhỏ là % hoàn thành; "✓ 1/2" là số bản ghi nghiệm thu đã duyệt trên tổng. Hoạt động được gộp thành bộ đếm — bấm **N hoạt động** (hoặc **Mở hết**) để bung ra. Bấm vào một ô để mở công việc tương ứng.

**Kiểm tra độ phủ** ngay dưới sơ đồ liệt kê các khoảng trống theo PMBOK, mỗi mục có liên kết tới phần tử cần sửa:
- gói công việc chưa có hoạt động, hoặc chưa có từ điển WBS;
- giao phẩm chưa có tiêu chí nghiệm thu, hoặc chưa có bản ghi nghiệm thu (tab Giao phẩm);
- hoạt động không thuộc gói công việc;
- mốc chưa gắn giao phẩm;
- mục cha chỉ có một mục con (gợi ý kiểm tra "quy tắc 100%": các con phải gộp lại đủ phạm vi của cha, không thừa không thiếu).

## 22. Dữ liệu cá nhân & quyền riêng tư

Trong **Cài đặt → Dữ liệu & quyền riêng tư** bạn có thể:

- **Tải dữ liệu của tôi**: một tệp JSON gồm hồ sơ (không có mật khẩu), các tổ chức bạn tham gia, công việc được giao, bình luận, điểm, huy hiệu, nhiệm vụ và nhật ký hoạt động của bạn.
- **Xoá tài khoản**: nhập mật khẩu để xác nhận. Hệ thống gỡ bạn khỏi mọi tổ chức, xoá dữ liệu cá nhân (điểm, huy hiệu, liên kết Telegram, phiên đăng nhập) và **ẩn danh** hồ sơ (email, tên, ảnh). Nội dung bạn đã viết trong không gian chung (bình luận, công việc) được giữ lại dưới tên **"Người dùng đã xoá"** để dự án của người khác không bị hỏng. Tổ chức chỉ có mình bạn sẽ bị xoá cùng. Nếu bạn là **Owner duy nhất** của một tổ chức còn người khác, hệ thống từ chối và yêu cầu chuyển quyền Owner hoặc xoá thành viên trước. Email cũ có thể đăng ký lại sau đó.

Trang **Điều khoản sử dụng** (`/terms`) và **Chính sách quyền riêng tư** (`/privacy`) công khai, có bản tiếng Việt và tiếng Anh, được liên kết từ trang đăng ký và chân trang chủ.

> **Dành cho người vận hành:** nội dung hai trang này là bản dự thảo tiêu chuẩn cho dịch vụ miễn phí; đặt `NEXT_PUBLIC_OPERATOR_NAME` và `NEXT_PUBLIC_CONTACT_EMAIL` cho web, và **nhờ tư vấn pháp lý rà soát** (đặc biệt phần dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP, chuyển dữ liệu ra nước ngoài, và điều khoản đồng ý) trước khi mở đăng ký công khai.

## 23. Nhập / xuất công việc bằng CSV

Ở tab **Công việc** có hai nút:

- **Xuất CSV** (mọi vai trò): tải toàn bộ WBS của dự án ra một tệp CSV mở được bằng Excel (UTF-8, tiếng Việt không lỗi). Mỗi dòng là một công việc theo thứ tự mã WBS, gồm mã, mã cha, tên, cấp WBS, trạng thái, độ ưu tiên, ngày, % hoàn thành, giờ ước tính, mốc, người phụ trách/hỗ trợ (email) và mô tả. Văn bản bắt đầu bằng `=`, `+`, `-`, `@` được thêm dấu `'` phía trước để Excel không chạy nó như công thức.
- **Nhập CSV** (Member trở lên): chọn tệp CSV — xuất từ PMTool hoặc tự soạn trong Excel/Google Sheets (dấu phẩy hoặc chấm phẩy đều được). Hệ thống **kiểm tra toàn bộ trước** và cho xem trước; nếu bất kỳ dòng nào lỗi thì **không tạo gì**, và mỗi lỗi ghi rõ số dòng. Khi hết lỗi bấm **Nhập N công việc**.

Chỉ cột `title` là bắt buộc. Các cột khác (tên cột tiếng Việt hoặc tiếng Anh đều nhận): `ref` (mã tuỳ ý của dòng, để dòng khác trỏ tới), `parent` (`ref` của dòng cha trong tệp, hoặc mã công việc có sẵn như `PRJ-12`), `type` (Giai đoạn/Giao phẩm/Gói công việc/Hoạt động), `status`, `priority`, `start`/`due` (`yyyy-mm-dd` hoặc `dd/mm/yyyy`), `percent`, `estimate_hours`, `milestone`, `assignee` và `supporters` (email thành viên của tổ chức, nhiều người ngăn bằng `;`), `description`. Cha có thể nằm sau con trong tệp; quy tắc cấp WBS vẫn được áp dụng (một hoạt động nhận con sẽ thành gói công việc). Tối đa 2000 dòng / 1 MB mỗi lần; nhập không tính điểm thưởng và không gửi thông báo Telegram. Bạn có thể **Tải tệp mẫu** ngay trong hộp thoại nhập.

## 24. Thông báo trong ứng dụng và "Việc của tôi"

**Chuông thông báo** ở thanh trên cùng (mọi trang của tổ chức) hiện số thông báo chưa đọc (cập nhật mỗi phút và khi bạn quay lại tab). Bạn được báo khi:

- được **giao việc** (người phụ trách hoặc người hỗ trợ — chỉ khi bạn mới được thêm vào, không báo lại khi sửa việc khác);
- có **bình luận** trong việc bạn phụ trách/hỗ trợ hoặc do bạn tạo (người viết không tự nhận thông báo);
- một giao phẩm được **nộp chờ nghiệm thu** (gửi tới PM/Admin/Owner), hoặc được **nghiệm thu / từ chối** (gửi tới người phụ trách và người tạo giao phẩm, kèm lý do từ chối).

Bấm một thông báo để mở đúng công việc/giao phẩm và tự đánh dấu đã đọc; **Đánh dấu đã đọc hết** ở đầu danh sách. Mỗi người chỉ thấy thông báo của chính mình. Thông báo Telegram (nếu đã liên kết) vẫn hoạt động song song.

**Việc của tôi** (menu trái): mọi việc bạn phụ trách hoặc hỗ trợ, **xuyên mọi dự án** của tổ chức, gom theo hạn: *Trễ hạn*, *Hôm nay*, *7 ngày tới*, *Sau đó*, *Chưa có hạn*; mỗi dòng cho biết dự án, vai trò (Phụ trách/Hỗ trợ), trạng thái, % hoàn thành. Mặc định ẩn việc đã xong (có ô bật lên).

## 25. Làm việc theo sprint (Scrum)

Sprint là một lớp lập kế hoạch đặt **lên trên chính các công việc bạn đã có** — không có danh sách công việc thứ hai. Mặc định tắt; bật theo từng dự án.

**Bật:** Cài đặt dự án → thẻ *Sprint* → tick "Làm việc theo sprint" (PM trở lên). Chọn đơn vị ước lượng: **điểm** (story points, tương đối, mặc định) hoặc **giờ** (dùng ước tính giờ sẵn có). Tab **Sprint** xuất hiện.

**Trang Sprint (Backlog):** bên trái là *Backlog* — các việc chưa vào sprint và chưa xong. Bên phải là các sprint đang chạy / kế hoạch, mỗi sprint có mục tiêu, ngày, thanh khối lượng (kế hoạch, đã xong, và vạch tốc độ trung bình các sprint gần nhất; vượt vạch thì cảnh báo "Vượt sức chứa"). **Kéo việc** từ backlog thả vào sprint (hoặc dùng ô chọn sprint trên từng dòng nếu không kéo thả được). Sửa điểm ngay trên dòng.

**Vòng đời:** *Kế hoạch* → **Bắt đầu sprint** (chỉ một sprint chạy tại một thời điểm; hệ thống ghi lại khối lượng cam kết) → **Đóng sprint** (chọn việc chưa xong chuyển sang sprint kế hoạch khác hoặc về backlog; hệ thống ghi khối lượng hoàn thành). Sprint đã đóng không nhận thêm việc và không sửa được; chỉ xoá được sprint còn ở trạng thái Kế hoạch (việc về backlog).

**Bảng (Kanban):** khi có sprint đang chạy, bảng mặc định chỉ hiện việc của sprint đó (bỏ tick để xem tất cả).

**Quyền:** tạo/sửa/bắt đầu/đóng/xoá sprint — Owner, Admin, PM. Gán việc vào sprint và sửa điểm — mọi vai trò được sửa công việc (Member trở lên); Viewer chỉ xem.

**Burndown:** bấm **Burndown** trên thẻ sprint đang chạy (hoặc ở mục "Sprint đã đóng") — xem mục 31. **Review sprint:** bấm **Review** trên thẻ sprint — xem mục 32. Chưa có (sẽ bổ sung): retrospective, tự lặp sprint.

## 26. Dự án riêng tư

Dùng cho công ty dịch vụ có nhiều khách hàng: mỗi khách chỉ thấy dự án của mình.

- **Bật:** tick "Dự án riêng tư" khi tạo dự án, hoặc trong Cài đặt dự án (PM trở lên). Người bật sẽ tự được thêm làm thành viên để không bị khoá khỏi dự án.
- **Ai thấy:** Chủ sở hữu và Quản trị viên của tổ chức luôn thấy mọi dự án. Người khác chỉ thấy dự án riêng tư nếu được **thêm vào dự án** (Cài đặt dự án → Thành viên dự án, với vai trò ghi đè, ví dụ Viewer cho khách).
- **Người không có quyền** không thấy dự án trong danh sách, dashboard tổ chức, "Việc của tôi" và dòng hoạt động; mở thẳng đường dẫn nhận "không tìm thấy" — không lộ việc dự án có tồn tại.
- **Mời khách:** mời họ vào tổ chức với vai trò Viewer (hoặc Member), rồi thêm vào đúng dự án. Lưu ý họ vẫn thấy các dự án **không** riêng tư của tổ chức — hãy đặt dự án chung thành riêng tư nếu không muốn khách thấy.
- **Giới hạn hiện tại:** dòng hoạt động cũ (trước khi có tính năng) của dự án không gắn mã dự án nên có thể còn hiện; danh sách thành viên tổ chức vẫn thấy tên nhau.

## 27. Cách điều hướng trong một dự án

Một dự án có **6 mục chính** trên thanh trên cùng; các màn hình cụ thể nằm ở hàng nút nhỏ bên dưới mục đang mở. Tên "tab" trong các phần trên (Bảng, Tiến độ, Điều lệ, …) là các màn hình con này.

| Mục | Gồm các màn hình |
|---|---|
| **Tổng quan** | Dashboard dự án |
| **Công việc** | Danh sách · Bảng (Kanban) · Sprint (khi đã bật) |
| **Lịch trình** | Tiến độ (Gantt) · Mốc quan trọng |
| **Kế hoạch** | Phạm vi · WBS · Điều lệ · Giao phẩm |
| **Quản trị** | Rủi ro/Vấn đề · Các bên liên quan · Tài liệu · Artifact |
| **Cài đặt** | Thông tin, dự án riêng tư, sprint, thành viên |

Bấm một mục sẽ mở màn hình đầu tiên của nó. Địa chỉ (URL) của từng màn hình không đổi nên liên kết đã lưu vẫn dùng được.

## 28. Tìm kiếm nhanh (Ctrl K) và thao tác khi rê chuột

- **Tìm kiếm nhanh:** bấm **Ctrl K** (Mac: **⌘ K**) ở bất kỳ đâu trong tổ chức, hoặc bấm ô "Tìm nhanh" trên thanh trên. Gõ để tìm **dự án**, **màn hình** và **công việc của dự án đang mở**; gõ không dấu cũng tìm được ("dang nhap" ra "Đăng nhập"), gõ nhiều từ theo thứ tự bất kỳ, gõ mã (như PRJ-12) cũng khớp. ↑/↓ để chọn, Enter để mở, Esc để đóng.
- **Nút sửa/xoá ẩn cho đến khi rê chuột** (hoặc chọn dòng bằng bàn phím) trong bảng Tài liệu, Các bên liên quan, Giao phẩm và ô chuyển sprint; trên màn hình cảm ứng chúng luôn hiện. Các nút thuộc quy trình (Nộp, Nghiệm thu, Từ chối) luôn hiện.

## 29. Nhân vật đại diện

Mỗi người được hiển thị bằng **nhân vật** mà họ đã chọn (Cài đặt cá nhân → Nhân vật), đồng nhất ở mọi màn hình: bình luận, lịch sử thay đổi, dòng hoạt động, bảng Kanban, danh sách công việc, bảng xếp hạng, người phụ trách/hỗ trợ, chủ sở hữu rủi ro, giao phẩm, tài liệu, mốc và menu người dùng. Ảnh đại diện Google **không còn được dùng để hiển thị**; nếu chưa chọn nhân vật thì dùng nhân vật mặc định. Người không còn là thành viên tổ chức hiện bằng chữ cái đầu. Các bên liên quan bên ngoài (không có tài khoản) cũng hiện bằng chữ cái đầu.

## 30. Báo cáo ngày (tự động) và so sánh với ngày trước

Vào **Tổng quan → Báo cáo ngày** của một dự án.

- **Tự động:** mỗi đêm lúc **23:55 (giờ Việt Nam)** hệ thống chốt số liệu của mọi dự án chưa lưu trữ. Sáng hôm sau (từ 08:00) **Chủ sở hữu, Quản trị viên và PM** của dự án nhận một **thông báo trên chuông**: "Báo cáo ngày 20/9: … Xong 5 · quá hạn 3 (+1) · tiến độ 62%"; bấm vào mở đúng ngày đó. Ngày yên ắng (không có thay đổi và không có việc quá hạn) thì không gửi, để không làm phiền. Dự án riêng tư chỉ báo cho người nhìn thấy nó.
- **Nội dung:** tiến độ chung, số việc hoàn thành/đang làm/bị chặn/quá hạn, rủi ro và vấn đề đang mở, giao phẩm đã nghiệm thu, mốc đã đạt, số việc xong/tạo mới/số thay đổi và số người hoạt động trong ngày, và tải của sprint đang chạy. Kèm danh sách **việc xong trong ngày**, **việc đến hạn nhưng chưa xong** và (với hôm nay) **việc đang bị chặn**.
- **So sánh:** mỗi con số có mũi tên ▲▼ so với **ngày hôm trước**, hoặc chọn **7 ngày trước** / **một ngày bất kỳ** ở ô "So với". Màu theo ý nghĩa: quá hạn tăng là đỏ, việc xong tăng là xanh; các số trung tính (ví dụ đang làm) để xám.
- **Xu hướng 14 ngày:** biểu đồ đường cho tiến độ, số việc xong, số quá hạn hoặc rủi ro mở. Dùng ‹ › hoặc chọn ngày để xem báo cáo cũ.
- **Hôm nay** được tính trực tiếp (nhãn "Đang cập nhật") rồi chốt lúc 23:55 (nhãn "Đã chốt").
- **Giới hạn:** hệ thống chỉ có số liệu **từ ngày tính năng bắt đầu chạy**; ngày trước đó hiện "chưa có số liệu" và không thể so sánh (không bịa số). Nếu máy chủ tắt đúng lúc 23:55, ngày đó không có bản chốt (số liệu hôm nay vẫn xem trực tiếp được). "Đến hạn nhưng chưa xong" tính theo trạng thái hiện tại, không phải lúc đó. Người có quyền xem dự án đều xem được báo cáo (kể cả Viewer).

## 31. Biểu đồ burndown của sprint

Biểu đồ cho thấy **khối lượng còn lại mỗi ngày** so với **đường lý tưởng** (giảm đều từ mức cam kết lúc bắt đầu về 0 vào ngày kết thúc), để biết sprint đang nhanh hay chậm hơn kế hoạch ngay giữa chừng.

- **Mở:** trang Sprint → **Burndown** trên sprint đang chạy, hoặc ở "Sprint đã đóng". Ai xem được dự án đều xem được (kể cả Viewer).
- **Đọc biểu đồ:** đường nét đứt là lý tưởng; đường vàng là thực tế còn lại; vạch đứng là hôm nay. Số **+N** ở một ngày là việc **thêm vào sprint sau khi bắt đầu** (phình phạm vi) — làm đường thực tế đi lên dù đội đã làm xong việc khác. Vòng rỗng là ngày không có số liệu (máy chủ tắt lúc chốt), lấy giá trị ngày trước.
- **Kết luận nhanh:** *Nhanh hơn kế hoạch / Đúng kế hoạch / Chậm hơn kế hoạch* (so với đường lý tưởng hôm nay, dung sai 10% mức cam kết), cùng dự báo: với tốc độ đã làm được, cuối sprint còn khoảng bao nhiêu. Sprint quá hạn vẫn được vẽ tiếp và báo số ngày quá hạn. Sprint đã đóng hiện kết quả cuối cùng.
- **Số liệu:** chốt lúc 23:55 mỗi đêm (giờ Việt Nam), riêng hôm nay tính trực tiếp; điểm đầu tiên ghi khi bấm **Bắt đầu sprint**, điểm cuối ghi khi đóng. Dùng đúng đơn vị của dự án (điểm hoặc giờ).
- **Giới hạn:** đường lý tưởng tính theo **ngày lịch** (kể cả cuối tuần, chưa loại ngày nghỉ). Sprint đã chạy **trước khi có tính năng** chỉ có dữ liệu từ ngày này trở đi (ngày đầu lấy mức cam kết đã lưu).

## 32. Báo cáo review sprint

Dùng cho buổi **sprint review**: nhìn lại sprint đã cam kết gì, giao được gì, còn gì dở, ai làm bao nhiêu, và so với các sprint trước. Mở bằng **Review** trên thẻ sprint đang chạy hoặc trong "Sprint đã đóng" (ai xem được dự án đều xem được).

- **Bản xem trước:** sprint đang chạy có review tạm theo trạng thái hiện tại để chuẩn bị buổi họp (nhãn "Bản xem trước"). **Kết quả cuối cùng được chốt khi bạn đóng sprint** (nhãn "Đã chốt").
- **Con số chính:** cam kết lúc bắt đầu; hoàn thành / tổng kế hoạch cuối cùng và tỷ lệ %; **phát sinh** (việc thêm vào sprint sau khi bắt đầu, có nhãn "phát sinh"); còn dở; và tốc độ trung bình so với các sprint trước. Tỷ lệ tính trên **mọi việc cuối cùng nằm trong sprint** — sprint nhận thêm việc và làm xong hết vẫn đạt 100%.
- **Việc đã hoàn thành** và **việc chưa xong**; việc dở ghi rõ đã chuyển đi đâu ("→ Sprint 4" hoặc "→ backlog"). Danh sách này được **lưu cố định lúc đóng sprint**, nên vẫn còn nguyên dù việc dở đã sang sprint khác.
- **Đóng góp theo người phụ trách:** số điểm/giờ và số việc mỗi người đã xong (việc chưa giao cho ai không tính vào từng người).
- **So với các sprint trước:** biểu đồ cột cam kết và hoàn thành của các sprint gần nhất, kèm đường tốc độ trung bình.
- **PM trở lên** ghi **đánh giá mục tiêu sprint** (Đạt / Đạt một phần / Không đạt — bấm lại để bỏ chọn) và **nhận xét buổi review** rồi bấm **Lưu nhận xét**. Người khác chỉ đọc.
- **Chia sẻ:** **Sao chép văn bản** (dán vào chat, email, biên bản) hoặc **In / PDF** (bản in bỏ thanh điều hướng, nền trắng).
- **Giới hạn:** sprint đã đóng **trước khi có tính năng** chỉ còn hai con số tổng (cam kết, đã xong) — không còn danh sách việc, và trang nói rõ điều đó. Việc "phát sinh" chỉ nhận biết được với việc vào sprint từ khi có tính năng. Đóng góp tính theo **người phụ trách chính** lúc đóng sprint, không chia theo người hỗ trợ.

## 33. Lịch sử thay đổi và nhật ký kiểm toán

Hệ thống **tự động ghi lại mọi thay đổi** của các phần chính: công việc, dự án, rủi ro/vấn đề, giao phẩm, bên liên quan, tài liệu, điều lệ, phạm vi, từ điển WBS, sprint, cột Kanban, artifact, phụ thuộc, người phụ trách, thành viên dự án, tổ chức, sản phẩm/dịch vụ và văn bản nghiên cứu & thiết kế của sản phẩm, phòng ban, hồ sơ nhân sự và thông tin cá nhân của nhân sự (riêng thông tin cá nhân chỉ ghi trường nào đổi, không ghi giá trị). Không cần làm gì thêm — phần nào được thêm về sau cũng có lịch sử.

- **Ghi gì:** ai làm, lúc nào, tạo/sửa/xoá, và với việc sửa là **từng trường trước → sau** (ví dụ "Trạng thái: Đã xác định → Đang xử lý"). Với mục **đã xoá**, nội dung của nó vẫn còn trong lịch sử. Nội dung dài (mô tả, điều lệ, phạm vi, artifact) chỉ ghi "đã thay đổi", **không lưu nguyên văn** trong lịch sử.
- **Xem lịch sử của một mục:** bấm **Lịch sử** trên dòng của rủi ro, giao phẩm, bên liên quan, tài liệu; ở đầu trang Điều lệ và Phạm vi; trên thẻ sprint; và ở cuối trang chi tiết công việc (gồm cả thay đổi người phụ trách, phụ thuộc, từ điển WBS của công việc đó).
- **Lịch sử cả dự án:** **Quản trị → Lịch sử**. Lọc theo loại, hành động (tạo/sửa/xoá), người thực hiện, khoảng ngày; nạp thêm khi cần. Ai xem được dự án đều xem được (dự án riêng tư chỉ những người có quyền vào).
- **Nhật ký kiểm toán toàn tổ chức:** mục **Nhật ký kiểm toán** ở thanh bên, chỉ **Chủ sở hữu và Quản trị viên**: mọi dự án, thành viên, thay đổi cài đặt, lọc thêm theo dự án.
- **Chỉ ghi khi thao tác thành công.** Thao tác bị từ chối hoặc lỗi không để lại dấu vết của thay đổi chưa hề xảy ra.
- **Người đã xoá tài khoản:** thay đổi của họ vẫn còn, hiện dưới tên ẩn danh "Người dùng đã xoá" — không lưu tên thật.
- **Giới hạn:** lịch sử **bắt đầu từ hôm tính năng chạy** (không dựng lại quá khứ; nhật ký hoạt động và lịch sử công việc cũ vẫn xem như trước). Thay đổi do tác vụ nền tự chạy (ví dụ nhắc hạn Telegram) không ghi. Xoá **cả tổ chức** thì lịch sử của tổ chức đó cũng mất theo. Lịch sử chưa có nút khôi phục — xem nội dung đã xoá để tạo lại.

## 34. Góp ý & phản hồi

Bất kỳ ai đã đăng nhập đều gửi được góp ý về chính PMTool (không phải về dữ liệu dự án) qua mục **Góp ý** trong menu tài khoản (góc trên phải).

- **Gửi góp ý:** chọn loại (**Báo lỗi**, **Góp ý/ý tưởng**, **Khác**) và viết nội dung. Nếu mở từ trong một tổ chức, tổ chức đó được ghi kèm để có thêm ngữ cảnh — không bắt buộc và người gửi không cần làm gì thêm.
- **Ai xem được:** chỉ những email trong biến môi trường `FEEDBACK_ADMIN_EMAILS` (đặt lúc triển khai, xem [trien-khai-mac-mini.md](trien-khai-mac-mini.md)) mới thấy mục **Quản lý góp ý** và đổi được trạng thái (Mới / Đã lên kế hoạch / Đang làm / Hoàn thành / Không thực hiện) cùng ghi chú nội bộ — người gửi không thấy ghi chú này. Nếu biến này để trống, góp ý vẫn gửi được nhưng không ai xem được danh sách.
- Góp ý không nằm trong lịch sử thay đổi của dự án (mục 33) vì đây là dữ liệu chung của cả hệ thống, không thuộc một tổ chức.

## 35. Sản phẩm/Dịch vụ và văn bản Nghiên cứu & Thiết kế

Mục **Sản phẩm** ở thanh bên quản lý các sản phẩm/dịch vụ của tổ chức. Một sản phẩm **tồn tại độc lập với dự án**: việc nghiên cứu và thiết kế diễn ra ở sản phẩm trước, sau đó mới tạo dự án để triển khai.

- **Tạo sản phẩm:** bấm **Tạo sản phẩm**, nhập **mã** (ví dụ `CRM`, duy nhất trong tổ chức, dùng trong đường dẫn), tên và mô tả. Chỉ Owner/Admin/PM tạo và sửa được; mọi thành viên đều xem được.
- **Tab Nghiên cứu & Thiết kế:** mỗi sản phẩm có đúng một văn bản gồm **Bối cảnh & vấn đề**, **Kết quả nghiên cứu**, **Phương án thiết kế đề xuất**, **Các phương án khác đã xem xét**, **Thời gian dự kiến** và **Ngân sách** (tóm tắt), **Giả định**, **Ràng buộc**, **Nhà tài trợ**, **Chủ sản phẩm được chỉ định**.
  - PM trở lên bấm **Lưu** để lưu nháp, lưu nhiều lần được.
  - Chỉ Owner/Admin bấm được **Phê duyệt**.
  - Giống Điều lệ: **sửa lại sau khi đã phê duyệt** thì văn bản tự quay về **Bản nháp** và phải phê duyệt lại.
- **Tab Dự án — tạo dự án triển khai:** nút **Tạo dự án triển khai** chỉ bật khi văn bản Nghiên cứu & Thiết kế **đã được phê duyệt**. Dự án tạo ra là một dự án bình thường (công việc, Gantt, điều lệ…), được liệt kê trong tab này. Một sản phẩm có thể có nhiều dự án.
- **Lịch sử:** thay đổi của sản phẩm và văn bản nghiên cứu được ghi lại, xem trong **Nhật ký kiểm toán** của tổ chức (Owner/Admin). Nội dung dài của văn bản chỉ ghi "đã thay đổi".
- **Chưa có:** lưu trữ sản phẩm từ giao diện, phân quyền riêng theo từng sản phẩm, và nút Lịch sử ngay trên trang sản phẩm.

## 36. Nhân sự và sơ đồ tổ chức

Mục **Nhân sự** ở thanh bên gồm ba tab: **Sơ đồ tổ chức**, **Nhân sự** và **Phòng ban**.

- **Ai làm được gì:** mọi thành viên tổ chức xem được sơ đồ và **thông tin công việc** của mọi người. Chỉ **Chủ sở hữu và Quản trị viên** tạo/sửa/xoá phòng ban và hồ sơ (kể cả PM cũng không). **Thông tin cá nhân** chỉ Chủ sở hữu, Quản trị viên và **chính người đó** xem và sửa được.
- **Phòng ban:** tạo cây nhiều cấp (ví dụ Ban Giám đốc › Khối Công nghệ › Nhóm Backend), mỗi phòng có mã (tuỳ chọn, không trùng), mô tả, **trực thuộc** và **trưởng phòng**. Không đặt được một phòng vào bên trong chính nó hay phòng con của nó. Phòng ban còn phòng con hoặc còn người (kể cả người kiêm nhiệm ở đó) thì không xoá được — chuyển họ đi trước.
- **Hồ sơ nhân sự:** không bắt buộc người đó dùng PMTool. Bấm **Thêm nhân sự** để tạo hồ sơ (họ tên, mã NV, chức danh, phòng ban, quản lý trực tiếp, email/điện thoại công việc, ngày vào/nghỉ, loại hợp đồng, trạng thái Đang làm việc / Tạm nghỉ / Đã nghỉ việc). **Thêm từ thành viên** tạo một lần hồ sơ cho mọi thành viên tổ chức chưa có, điền sẵn tên và email.
- **Gắn tài khoản:** chọn **Tài khoản PMTool** trong hồ sơ để người đó thấy nút **Hồ sơ của tôi** và tự cập nhật thông tin cá nhân. Mỗi tài khoản gắn với tối đa một hồ sơ. Khi một người bị xoá khỏi tổ chức hoặc xoá tài khoản, hồ sơ vẫn được giữ (thuộc về tổ chức) nhưng không còn gắn với tài khoản.
- **Quản lý trực tiếp:** không chọn được chính người đó hay một người cấp dưới của họ (tránh vòng lặp). Xoá một hồ sơ thì cấp dưới của người đó không còn quản lý trực tiếp và phòng ban họ làm trưởng không còn trưởng phòng.
- **Kiêm nhiệm:** một người có thể đảm nhận thêm vị trí ở phòng ban khác. Trong form hồ sơ, mục **Vị trí kiêm nhiệm** → **+ Thêm vị trí kiêm nhiệm**, chọn phòng ban, chức danh tại đó và (tuỳ chọn) người quản lý tại vị trí đó; tối đa 10 vị trí, không trùng phòng ban chính và không lặp phòng ban. Vị trí chính vẫn là các ô Phòng ban, Chức danh, Quản lý trực tiếp. Người kiêm nhiệm hiện ở mọi phòng ban của họ (gắn nhãn **Kiêm nhiệm**), được tính vào số người của từng phòng và được lọc ra khi lọc danh sách theo phòng đó; tổng số người của một nhánh vẫn đếm mỗi người một lần. Trong sơ đồ **Theo quản lý trực tiếp**, họ hiện thêm dưới người quản lý ở vị trí kiêm nhiệm (khung nét đứt). Trưởng phòng có thể là người kiêm nhiệm ở phòng đó.
- **Sơ đồ tổ chức:** chuyển giữa **Theo phòng ban** (mỗi ô là một phòng: trưởng phòng, tổng số người kể cả phòng con, bấm **Xem thành viên**) và **Theo quản lý trực tiếp** (ai báo cáo cho ai). Người đã nghỉ việc được ẩn, bật **Hiện người đã nghỉ** để xem. Sơ đồ rộng thì cuộn ngang.
- **Thông tin cá nhân:** ngày sinh, giới tính, điện thoại/email cá nhân, địa chỉ, liên hệ khẩn cấp, số CCCD/hộ chiếu (ngày, nơi cấp), mã số thuế, số BHXH, số tài khoản và ngân hàng. Số giấy tờ và số tài khoản hiển thị dạng che (chỉ 4 số cuối), bấm **Hiện** để xem đầy đủ; chúng được **mã hoá** trong cơ sở dữ liệu. Nếu máy chủ chưa cấu hình khoá mã hoá, nhóm "Giấy tờ & tài khoản" không lưu và không xem được (các phần khác vẫn dùng bình thường).
- **Xuất dữ liệu:** bản xuất tổ chức (Owner/Admin) gồm phòng ban và hồ sơ kèm thông tin cá nhân; bản xuất dữ liệu cá nhân của mỗi người gồm các hồ sơ nhân sự gắn với tài khoản của họ.
- **Lưu ý pháp lý:** thông tin cá nhân (đặc biệt số tài khoản ngân hàng) thuộc phạm vi Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân. Tổ chức dùng tính năng này cần có căn cứ xử lý (hợp đồng lao động, sự đồng ý) và thông báo cho người lao động.
- **Chưa có:** lương/phụ cấp, chấm công, nghỉ phép, tải tệp hợp đồng/ảnh giấy tờ, nhập hồ sơ hàng loạt từ CSV, kéo thả trên sơ đồ.

## 37. Lịch họp

Mục **Lịch họp** ở thanh bên liệt kê các cuộc họp theo từng ngày: tab **Sắp tới** (từ hôm nay) và **Đã qua**. Mặc định chỉ hiện cuộc họp **của tôi** (do mình tổ chức hoặc được mời); bỏ chọn **Chỉ cuộc họp của tôi** để xem mọi cuộc họp mình được phép thấy. Trong mỗi dự án còn có tab **Lịch trình › Cuộc họp**, chỉ hiện các cuộc họp của dự án đó.

- **Danh sách / Tuần / Tháng:** chọn chế độ xem ở đầu trang; dùng **‹ Hôm nay ›** để chuyển tuần/tháng. Chế độ đang xem và ngày đang xem nằm trên đường dẫn: bấm vào một cuộc họp rồi quay lại vẫn đúng tuần/tháng đó, và gửi được link cho người khác. Lần sau mở Lịch họp, máy sẽ nhớ chế độ xem bạn dùng gần nhất.
  - **Tuần** (thứ Hai → Chủ nhật): trên máy tính là lưới giờ (mặc định 7:00–20:00, tự mở rộng nếu có cuộc họp sớm/muộn hơn), các cuộc họp trùng giờ xếp cạnh nhau, vạch đỏ là giờ hiện tại. **Bấm vào chỗ trống** để lên lịch họp đúng ngày và nửa giờ đó. Trên điện thoại, tuần hiện thành 7 ngày xếp dọc, mỗi ngày có nút **+** để lên lịch.
  - **Tháng:** mỗi ô ngày hiện tối đa 3 cuộc họp đầu tiên (“+n nữa” nếu nhiều hơn); trên điện thoại là các chấm màu. Bấm một ngày để xem danh sách cuộc họp của ngày đó ngay dưới lưới, kèm nút **+ Lên lịch ngày này**.
  - Màu: xanh dương = đã lên lịch, xanh lá = đã họp, xám gạch ngang = đã huỷ, nhạt = bạn đã từ chối.

- **Lên lịch:** bấm **+ Lên lịch họp**, nhập tiêu đề, ngày, giờ bắt đầu/kết thúc (hoặc bấm nhanh 15 phút … 2 giờ), địa điểm, link họp trực tuyến (Google Meet, Zoom, Teams…), nội dung cần bàn và chọn người tham dự. Người tổ chức luôn có trong danh sách. Giờ được nhập và hiển thị theo múi giờ của máy bạn.
- **Gắn dự án hay toàn tổ chức:** chọn dự án để cuộc họp thuộc dự án đó (tạo từ tab Cuộc họp của dự án thì dự án được chọn sẵn); để trống là cuộc họp chung của tổ chức. Cuộc họp của **dự án riêng tư** chỉ người xem được dự án đó mới thấy, và chỉ mời được những người này.
- **Họp định kỳ:** ở ô **Lặp lại**, chọn hàng tuần 4/8/12 buổi, 6 tháng hoặc 1 năm. Mỗi buổi là một cuộc họp riêng, có nội dung, biên bản và người tham dự của riêng nó. Trang chi tiết ghi rõ vị trí trong chuỗi (ví dụ *Hàng tuần · buổi 2/4*).
- **Sửa họp định kỳ (như Google Calendar):** bấm **Sửa** trên một buổi rồi **Lưu**, chọn áp dụng cho **Chỉ cuộc họp này**, **Cuộc họp này và các buổi sau** hoặc **Tất cả cuộc họp trong chuỗi**. Các buổi khác chỉ nhận những gì bạn vừa đổi (tiêu đề, giờ, địa điểm, link họp, nội dung, người tham dự); buổi nào đã được sửa riêng phần khác vẫn giữ phần đó. Đổi giờ thì các buổi kia được dời cùng một khoảng (ví dụ lùi 1 tiếng, hoặc chuyển từ thứ Hai sang thứ Ba). Thêm/bớt người áp dụng cho từng buổi; câu trả lời của những người còn lại được giữ. Biên bản và trạng thái luôn chỉ thuộc về buổi đang sửa, và các buổi **đã họp xong** không bị đổi. Chọn **Cuộc họp này và các buổi sau** từ giữa chuỗi sẽ tách các buổi đó thành một chuỗi riêng (các buổi trước giữ nguyên).
- **Đổi số buổi lặp lại:** trong form sửa, ô **Lặp lại** tính từ buổi đang mở. Chọn nhiều buổi hơn sẽ thêm buổi mới ở cuối chuỗi (cùng giờ; người tham dự nhận lời mời ở trạng thái Chưa trả lời); chọn ít hơn sẽ xoá các buổi cuối; chọn **Không lặp** thì bỏ mọi buổi sau. Thay đổi này luôn áp dụng cho **buổi này và các buổi sau**. Với một cuộc họp đơn, chọn **Hàng tuần, N buổi** để biến nó thành họp định kỳ.
- **Cảnh báo trùng giờ:** khi chọn giờ và người tham dự, nếu ai đó đã có cuộc họp khác cùng lúc thì hiện cảnh báo. Đây chỉ là nhắc nhở, vẫn lưu được; và chỉ dựa trên các cuộc họp bạn được phép thấy.
- **Trả lời lời mời:** người được mời bấm **Tham gia** hoặc **Không tham gia** trên trang cuộc họp. Danh sách có nhãn **Cần trả lời** cho cuộc họp bạn chưa trả lời. Người tổ chức thấy ai tham gia, ai từ chối, ai chưa trả lời.
- **Nội dung và biên bản:** gõ thẳng vào ô **Nội dung họp** và **Biên bản họp**. Nội dung **tự lưu** khi bạn ngừng gõ hoặc bấm ra ngoài, kèm chữ "✓ Đã lưu".
- **Việc cần làm sau họp:** với cuộc họp của một dự án, gõ vào ô **Thêm việc cần làm…** rồi Enter. Mỗi dòng thành một công việc trong dự án đó, gắn với cuộc họp và hiện ngay dưới biên bản (trạng thái, người phụ trách, hạn). Cuộc họp chung của tổ chức không tạo việc cần làm được.
- **Ghi chú họp của dự án:** trong dự án, tab **Lịch trình › Ghi chú họp** gom biên bản của mọi cuộc họp **đã diễn ra** (không tính cuộc họp đã huỷ), mới nhất lên đầu. Đây là cùng một biên bản với ô **Biên bản họp** trong cuộc họp: ghi ở đâu cũng được, nội dung tự lưu.
  - Lọc **Tất cả / Đã có biên bản / Chưa có biên bản** để biết buổi nào còn thiếu ghi chép; ô **Tìm trong ghi chú** tìm theo tiêu đề, nội dung và biên bản, gõ không dấu cũng được.
  - Mỗi mục có ngày giờ, người tham dự, số việc cần làm sau họp; bấm tiêu đề để mở cuộc họp, bấm **Xem trên lịch** để mở lịch họp của dự án đúng tuần đó.
  - Từ tab **Cuộc họp** có nút **📝 Ghi chú họp**; từ trang một cuộc họp của dự án có link **Tất cả ghi chú họp của …** ngay dưới biên bản. Nút **+ Cuộc họp mới** tạo cuộc họp của dự án (chọn ngày đã qua nếu muốn ghi lại một buổi họp đã diễn ra).
  - Ai sửa được cuộc họp thì sửa được biên bản ở đây; người khác chỉ xem.
- **Kết thúc / huỷ:** **✓ Đã họp xong** đánh dấu cuộc họp đã diễn ra; **Huỷ họp** giữ lại cuộc họp với trạng thái *Đã huỷ* và báo cho người được mời; **Mở lại** đưa về trạng thái đã lên lịch.
- **Xoá:** chỉ người tổ chức hoặc quản lý (Chủ sở hữu, Quản trị viên, PM) mới xoá được. Với họp định kỳ, chọn xoá **chỉ buổi này**, **buổi này và các buổi sau** hoặc **tất cả các buổi trong chuỗi**. Không hoàn tác được. Các việc cần làm đã tạo vẫn giữ nguyên trong dự án.
- **Đưa vào lịch cá nhân:** **Tải file lịch (.ics)** để mở bằng Outlook, Lịch Apple hay Google Calendar; hoặc bấm **Thêm vào Google Calendar** để mở sẵn form tạo sự kiện. **Vào họp** mở link họp trực tuyến.
- **Ai làm được gì:** mọi thành viên trừ Người xem (VIEWER) đều tạo được cuộc họp. Trong dự án, vai trò riêng của dự án được tính thay cho vai trò tổ chức. **Sửa** (giờ, người tham dự, nội dung, biên bản, trạng thái) dành cho người tổ chức, người được mời có quyền chỉnh sửa, và quản lý. Người xem chỉ xem và trả lời lời mời.
- **Thông báo:** người được mời nhận thông báo trong chuông (bấm để mở cuộc họp) và qua Telegram nếu đã liên kết (xem [mục 16](#16-thông-báo-telegram)). Telegram nhắc trước khoảng 15 phút cho cuộc họp chưa huỷ.
- **Chưa có:** kéo thả để đổi giờ trên lịch, đồng bộ hai chiều với Google Calendar/Outlook, đặt phòng họp, kiểu lặp khác hàng tuần (hàng ngày, hàng tháng, cách tuần).

## 38. Chương trình (nhóm dự án)

**Chương trình** gom các dự án cùng hướng tới một mục tiêu, ví dụ *Chuyển đổi số 2027* gồm các dự án ERP, CRM và Nâng cấp hạ tầng, để theo dõi chung tiến độ, rủi ro và thời hạn. Mỗi dự án thuộc tối đa một chương trình; dự án vẫn hoạt động như bình thường.

- **Tạo:** mục **Chương trình** ở thanh bên → **+ Tạo chương trình**. Nhập tên (mã được gợi ý từ chữ cái đầu, ví dụ *CDS2027*, sửa được), mục tiêu, người quản lý chương trình, ngày bắt đầu/kết thúc (để trống thì lấy theo các dự án) và tick các dự án có sẵn để đưa vào ngay.
- **Trang chương trình:**
  - **Tiến độ** = số việc đã xong / tổng số việc của mọi dự án trong chương trình; cùng số dự án, **việc quá hạn** và **dự án trễ hạn** (đã qua ngày kết thúc dự kiến mà chưa hoàn thành hay lưu trữ).
  - **Dòng thời gian:** mỗi dự án là một thanh từ ngày bắt đầu đến ngày kết thúc dự kiến; phần đậm là phần việc đã xong, thanh đỏ là dự án trễ hạn, vạch đỏ dọc là hôm nay. Dự án chưa có ngày hiện *Chưa có ngày*.
  - **Bảng dự án:** trạng thái, tiến độ, số việc quá hạn, rủi ro/vấn đề đang mở, ngày kết thúc dự kiến và **mốc tới** (mốc quan trọng gần nhất chưa xong). Bấm tên dự án để mở dashboard của dự án.
  - **Việc quá hạn trong chương trình:** các việc trễ hạn lâu nhất của mọi dự án, bấm để mở.
- **Thêm/bỏ dự án:** trên trang chương trình, chọn một dự án có sẵn rồi **Thêm**, hoặc **+ Dự án mới** để tạo dự án nằm sẵn trong chương trình; nút **Bỏ** đưa dự án ra khỏi chương trình (dự án vẫn giữ nguyên). Cũng có thể chọn chương trình trong form **Tạo dự án**, hoặc đổi ở **Cài đặt** của dự án (ô **Chương trình**).
- **Danh sách dự án** được xếp theo chương trình, dự án lẻ nằm cuối dưới dòng *Không thuộc chương trình*. Đầu mỗi dự án thuộc chương trình có dòng **Chương trình: …** để quay lại trang chương trình.
- **Độ ưu tiên:** mỗi chương trình và mỗi dự án có độ ưu tiên **Khẩn cấp**, **Cao**, **Trung bình** (mặc định) hoặc **Thấp**. Chọn ở form tạo, ở **Sửa** chương trình hoặc ở **Cài đặt** dự án. Trang **Chương trình**, trang **Dự án** (cả thứ tự các nhóm chương trình) và bảng dự án trong một chương trình đều xếp mức cao lên trước; cùng mức thì chương trình theo trạng thái rồi mới tạo trước, dự án trong danh sách theo mới tạo trước, dự án trong chương trình theo ngày bắt đầu.
- **Xoá chương trình** không xoá dự án nào; các dự án chỉ không còn thuộc chương trình đó.
- **Ai làm được gì:** mọi thành viên đều xem được chương trình. Chủ sở hữu, Quản trị viên và PM tạo, sửa, xoá chương trình và thêm/bỏ dự án. **Người quản lý chương trình** (dù là Thành viên) sửa được chương trình và thêm/bỏ dự án, nhưng không xoá được chương trình. Đổi chương trình ở Cài đặt dự án cần quyền sửa dự án đó.
- **Dự án riêng tư** chỉ được tính và hiện trong chương trình với người xem được dự án đó (xem [mục 26](#26-dự-án-riêng-tư)); người khác thấy con số tổng hợp không gồm dự án ấy. Chỉ thêm được vào chương trình những dự án mình xem được.
- **Chưa có:** ngân sách/chi phí cấp chương trình, phụ thuộc giữa các dự án, Gantt gộp ở mức công việc.

## 39. Tài chính dự án (chi phí thực tế)

Ghi nhận **các khoản chi thực tế** của từng dự án (đơn vị **VND**, số nguyên) và xem tổng hợp chi phí toàn tổ chức. Đây là phần **nhạy cảm**: chỉ những người phù hợp mới thấy.

- **Ai thấy:** **Chủ sở hữu** và **Quản trị viên** luôn xem và sửa được. Người khác (PM, Thành viên, Người xem) chỉ thấy khi được **cấp quyền tài chính**. Người được cấp quyền cũng xem và ghi chi phí được, kể cả khi vai trò là Người xem. Người không có quyền sẽ không thấy tab hay mục **Tài chính**, và mở link trực tiếp thì nhận thông báo *Bạn không có quyền xem tài chính*.
- **Cấp/gỡ quyền:** **Cài đặt tổ chức → Thành viên**, cột **Tài chính**: tick để cấp, bỏ tick để gỡ. Chỉ Chủ sở hữu/Quản trị viên làm được. Dòng của Chủ sở hữu và Quản trị viên hiện *Luôn có* và không bỏ tick được. Mỗi lần cấp/gỡ đều được ghi vào **Nhật ký kiểm toán**.
- **Quyền theo tổ chức:** quyền tài chính đi theo vai trò trong tổ chức, không theo vai trò riêng ở từng dự án. Riêng **dự án riêng tư** chỉ hiện với người được cấp quyền nếu họ cũng là thành viên của dự án đó.
- **Trong dự án:** tab **Tài chính** (cạnh **Cài đặt**).
  - Phía trên là **Tổng chi**, **Chi tháng này**, **Số khoản chi**, biểu đồ **Theo hạng mục** và **12 tháng gần đây**.
  - **+ Ghi khoản chi** mở form gồm: ngày chi, hạng mục, nội dung, số tiền, nhà cung cấp, số chứng từ/hoá đơn, ghi chú. Hạng mục chọn từ danh sách hạng mục của tổ chức (xem **Hạng mục chi phí** bên dưới). Ô số tiền tự thêm dấu chấm phân cách hàng nghìn, và dán *3.500.000* hay *3500000 đ* đều được. Tối đa 999 tỷ cho một khoản.
  - Bảng các khoản chi xếp mới nhất trước, có nút **Sửa**/**Xoá** từng dòng. Có thể lọc theo hạng mục và tìm theo nội dung, nhà cung cấp hoặc số chứng từ (không cần gõ dấu). Khi đang lọc, bảng hiện tổng của các dòng đang lọc.
  - **Thanh toán:** mỗi khoản chi có **Trạng thái thanh toán** (*Đã thanh toán* / *Chưa thanh toán*, mặc định *Đã thanh toán*) và **Hình thức thanh toán** (*Tiền mặt, Chuyển khoản, Thẻ, Ví điện tử, Khác*, có thể bỏ trống). Trong bảng, dưới số tiền có chấm xanh *Đã TT* hoặc chấm cam *Chưa TT*; **bấm vào đó để đổi** nhanh mà không cần mở form. Hình thức thanh toán hiện ở dòng phụ dưới nội dung. Có bộ lọc theo trạng thái thanh toán, và ô **Số khoản chi** ghi thêm *N khoản chưa thanh toán · tổng tiền* khi còn khoản chưa trả.
  - **Xuất CSV** tải đúng các dòng đang hiện ra một tệp mở được bằng Excel.
- **Khoản định kỳ hàng tháng** (thuê văn phòng, lương, thuê máy chủ, phí thuê bao…): trong form **+ Ghi khoản chi**, tick **Lặp lại hàng tháng**.
  - **Ngày bắt đầu** quyết định ngày ghi mỗi tháng. Ví dụ bắt đầu ngày 31 thì tháng 4 ghi vào ngày 30, tháng 2 ghi vào ngày 28/29. **Kết thúc** để trống nếu lặp đến khi tự dừng.
  - Đến ngày, hệ thống **tự ghi một khoản chi thật** vào bảng, gắn nhãn 🔁 *Định kỳ*. Nhờ vậy tổng chi luôn là số đã phát sinh, không gồm các tháng tương lai. Nếu ngày bắt đầu đã qua, các tháng đã đến hạn được ghi ngay khi tạo.
  - Thẻ **Khoản định kỳ hàng tháng** liệt kê từng khoản với số tiền/tháng, ngày ghi, lần tới, ngày kết thúc, số lần đã ghi và trạng thái *Đang chạy / Tạm dừng / Đã kết thúc*. Ô **Chi tháng này** ghi thêm tổng định kỳ mỗi tháng.
  - **Sửa** (số tiền, nội dung, hạng mục, nhà cung cấp, ngày kết thúc) chỉ áp dụng cho các tháng **chưa ghi**; khoản đã ghi giữ nguyên và có thể sửa riêng trong bảng. Xoá ngày kết thúc hoặc kéo dài nó thì khoản đã kết thúc chạy lại, các tháng còn thiếu tới hôm nay được ghi bù.
  - **Tạm dừng**: các tháng trong thời gian dừng **không** được ghi, kể cả sau khi bấm **Tiếp tục**.
  - **Xoá** khoản định kỳ: dừng hẳn, các khoản chi đã ghi vẫn được giữ.
  - Khoản định kỳ không có số chứng từ (mỗi tháng một hoá đơn khác nhau). Nhập số chứng từ vào từng khoản đã ghi nếu cần.
  - Khoản định kỳ có thể chọn **hình thức thanh toán**; mỗi tháng được ghi vào ở trạng thái **Chưa thanh toán**, khi trả xong thì bấm *Chưa TT* trên dòng đó để chuyển thành *Đã TT*.
- **Hạng mục chi phí:** mỗi tổ chức có danh sách hạng mục riêng, ban đầu gồm *Nhân sự, Thiết bị, Thuê ngoài, Phần mềm/dịch vụ, Đi lại/công tác, Khác*. **Chủ sở hữu** và **Quản trị viên** quản lý danh sách ở **Cài đặt tổ chức → Hạng mục chi phí**, hoặc bấm **Quản lý hạng mục** trên trang **Tài chính** của tổ chức.
  - **Thêm hạng mục**: nhập tên rồi bấm nút. Tên không được trùng, không phân biệt hoa thường. Tối đa 50 hạng mục.
  - **Đổi tên**: tên mới áp dụng ngay cho mọi khoản chi đã ghi.
  - **↑ / ↓**: đổi thứ tự trong danh sách chọn và trong biểu đồ theo hạng mục.
  - **Ẩn**: bỏ hạng mục khỏi danh sách chọn khi ghi khoản mới. Các khoản chi cũ vẫn giữ hạng mục đó, và vẫn sửa được. Bấm **Hiện lại** để dùng tiếp.
  - **Xoá**: chỉ xoá được hạng mục **chưa có khoản chi nào** (kể cả khoản định kỳ). Hạng mục đang dùng thì hãy ẩn.
  - Luôn phải còn ít nhất một hạng mục đang dùng. Người được cấp quyền tài chính chỉ chọn hạng mục, không sửa được danh sách.
- **Toàn tổ chức:** mục **Tài chính** ở thanh bên. Trang này có tổng chi, chi tháng này, số khoản chưa thanh toán, theo hạng mục, theo 12 tháng, và bảng **Theo dự án** (số khoản, lần chi gần nhất, tổng, tỷ trọng). Bấm tên dự án để mở trang tài chính của dự án đó.
- **Không lộ ra chỗ khác:** khoản chi **không** xuất hiện trong luồng hoạt động, thông báo hay lịch sử thay đổi của dự án, vì những chỗ đó mọi thành viên đều xem được. **Xuất dữ liệu tổ chức** (chỉ Chủ sở hữu/Quản trị viên) có kèm các khoản chi.
- **Chưa có:** lặp theo tuần/quý/năm, ngân sách và so sánh với ngân sách, doanh thu/thanh toán, tổng hợp theo chương trình, đính kèm ảnh chứng từ, nhiều loại tiền tệ.
