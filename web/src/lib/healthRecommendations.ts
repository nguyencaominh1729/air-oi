export type HealthIconKey = 'mask' | 'outdoor' | 'indoor' | 'sensitive';

export interface HealthRecommendationItem {
  id: HealthIconKey;
  title: string;
  action: string;
  level: 'safe' | 'caution' | 'warning' | 'danger';
}

export interface HealthAdviceBundle {
  headline: string;
  summary: string;
  items: readonly HealthRecommendationItem[];
}

/**
 * Generates actionable Vietnamese health recommendations calibrated to US AQI, PM2.5, and NO2.
 */
export function buildHealthRecommendations(
  usAqi: number,
  pm25: number,
  no2 = 0,
): HealthAdviceBundle {
  const highNo2Note =
    no2 >= 25
      ? ' Tránh đứng lâu sát trục giao thông lớn do nồng độ NO₂ cao.'
      : '';

  if (usAqi <= 50) {
    return {
      headline: 'Không khí trong lành — lý tưởng để vận động ngoài trời',
      summary: `PM2.5 ở mức ${pm25.toFixed(1)} µg/m³, rủi ro sức khỏe rất thấp cho mọi nhóm tuổi.${highNo2Note}`,
      items: [
        {
          id: 'mask',
          title: 'Khẩu trang',
          action: 'Không bắt buộc khẩu trang lọc bụi mịn; đeo khẩu trang thường khi di chuyển đường đông.',
          level: 'safe',
        },
        {
          id: 'outdoor',
          title: 'Hoạt động ngoài trời',
          action: 'Thoải mái chạy bộ, đạp xe và tập thể dục ngoài trời trong suốt cả ngày.',
          level: 'safe',
        },
        {
          id: 'indoor',
          title: 'Thông gió trong nhà',
          action: 'Nên mở cửa sổ đón gió tự nhiên giúp lưu thông không khí tươi.',
          level: 'safe',
        },
        {
          id: 'sensitive',
          title: 'Nhóm nhạy cảm',
          action: 'Trẻ nhỏ, người cao tuổi và người có bệnh hô hấp sinh hoạt hoàn toàn bình thường.',
          level: 'safe',
        },
      ],
    };
  }

  if (usAqi <= 100) {
    return {
      headline: 'Chất lượng không khí chấp nhận được — lưu ý nhóm nhạy cảm',
      summary: `PM2.5 đạt ${pm25.toFixed(1)} µg/m³ (vượt ngưỡng khuyến nghị WHO 24h là 15 µg/m³).${highNo2Note}`,
      items: [
        {
          id: 'mask',
          title: 'Khẩu trang',
          action: 'Nên chuẩn bị khẩu trang lọc bụi mịn (N95/KF94) khi di chuyển xe máy giờ cao điểm.',
          level: 'caution',
        },
        {
          id: 'outdoor',
          title: 'Hoạt động ngoài trời',
          action: 'Hoạt động bình thường; ưu tiên khung giờ trưa – đầu chiều ít tích tụ bụi hơn.',
          level: 'safe',
        },
        {
          id: 'indoor',
          title: 'Không gian trong nhà',
          action: 'Bật máy lọc không khí chế độ nhẹ buổi tối; hạn chế mở cửa hướng mặt đường lớn.',
          level: 'caution',
        },
        {
          id: 'sensitive',
          title: 'Nhóm nhạy cảm',
          action: 'Người hen suyễn, viêm mũi dị ứng nên giảm cường độ vận động mạnh kéo dài ngoài trời.',
          level: 'caution',
        },
      ],
    };
  }

  if (usAqi <= 150) {
    return {
      headline: 'Không khí mức Kém — khuyến cáo bảo vệ hô hấp khi ra đường',
      summary: `PM2.5 đạt ${pm25.toFixed(1)} µg/m³ (gấp ${(pm25 / 15).toFixed(1).replace('.', ',')}× chuẩn WHO 24h). Nhóm nhạy cảm dễ bị kích ứng.${highNo2Note}`,
      items: [
        {
          id: 'mask',
          title: 'Khẩu trang N95 / KN95',
          action: 'Khuyến nghị đeo khẩu trang đạt chuẩn lọc PM2.5 (N95/KF94) kín sống mũi khi ra ngoài.',
          level: 'warning',
        },
        {
          id: 'outdoor',
          title: 'Hoạt động ngoài trời',
          action: 'Giảm thời gian tập thể thao gắng sức ngoài trời; ưu tiên tập trong phòng kín có lọc khí.',
          level: 'warning',
        },
        {
          id: 'indoor',
          title: 'Đóng cửa & Lọc khí',
          action: 'Đóng kín cửa sổ hướng gió bụi và vận hành máy lọc không khí HEPA ở mức trung bình.',
          level: 'warning',
        },
        {
          id: 'sensitive',
          title: 'Nhóm nhạy cảm',
          action: 'Trẻ em, người già, phụ nữ mang thai và bệnh nhân tim phổi hạn chế tối đa việc ra ngoài.',
          level: 'danger',
        },
      ],
    };
  }

  return {
    headline: 'Cảnh báo Ô nhiễm Xấu / Rất xấu — bảo vệ hô hấp khẩn cấp',
    summary: `PM2.5 vọt lên ${pm25.toFixed(1)} µg/m³ (gấp ${(pm25 / 15).toFixed(1).replace('.', ',')}× chuẩn WHO). Nguy cơ ảnh hưởng trực tiếp tới sức khỏe cộng đồng.${highNo2Note}`,
    items: [
      {
        id: 'mask',
        title: 'Bắt buộc khẩu trang N95',
        action: 'Đeo khẩu trang N95/FFP2 ôm sát khuôn mặt mỗi khi bước ra khỏi nhà, kể cả quãng đường ngắn.',
        level: 'danger',
      },
      {
        id: 'outdoor',
        title: 'Tránh hoạt động ngoài trời',
        action: 'Hủy hoặc dời toàn bộ hoạt động thể thao, chạy bộ và sự kiện ngoài trời vào không gian kín.',
        level: 'danger',
      },
      {
        id: 'indoor',
        title: 'Lọc không khí tối đa',
        action: 'Đóng kín toàn bộ cửa ra vào, chạy máy lọc HEPA công suất cao và rửa mũi bằng nước muối sinh lý.',
        level: 'danger',
      },
      {
        id: 'sensitive',
        title: 'Nhóm nhạy cảm',
        action: 'Ở yên trong nhà, mang sẵn thuốc cắt cơn hen/hô hấp và theo dõi triệu chứng tức ngực, khó thở.',
        level: 'danger',
      },
    ],
  };
}
