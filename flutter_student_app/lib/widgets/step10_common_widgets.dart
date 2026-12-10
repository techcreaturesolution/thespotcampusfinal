import 'package:flutter/material.dart';

class Step10ErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const Step10ErrorState({
    super.key,
    required this.message,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.error_outline_rounded, size: 48, color: Colors.red.shade400),
            const SizedBox(height: 12),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 14, color: Color(0xFF475569)),
            ),
            const SizedBox(height: 16),
            ElevatedButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh, size: 18),
              label: const Text('Retry'),
            ),
          ],
        ),
      ),
    );
  }
}

class Step10EmptyState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;

  const Step10EmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFFEEF2FF),
                shape: BoxShape.circle,
              ),
              child: Icon(icon, size: 36, color: const Color(0xFF4F46E5)),
            ),
            const SizedBox(height: 14),
            Text(
              title,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w700,
                color: Color(0xFF1E293B),
              ),
            ),
            const SizedBox(height: 6),
            Text(
              subtitle,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
            ),
          ],
        ),
      ),
    );
  }
}

class Step10StatusBadge extends StatelessWidget {
  final String label;
  final Color color;

  const Step10StatusBadge({
    super.key,
    required this.label,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          color: color,
        ),
      ),
    );
  }
}

Color step10StatusColor(String status) {
  switch (status.toUpperCase()) {
    case 'COMPLETED':
    case 'EVALUATED':
    case 'SUBMITTED':
    case 'ACCEPTED':
    case 'IMPROVING':
      return const Color(0xFF059669);
    case 'IN_PROGRESS':
    case 'ONGOING':
    case 'ACTIVE':
    case 'REGISTERED':
    case 'ENROLLED':
      return const Color(0xFF2563EB);
    case 'UPCOMING':
    case 'PENDING':
    case 'DRAFT':
      return const Color(0xFFD97706);
    case 'OVERDUE':
    case 'MISSED':
    case 'CANCELLED':
    case 'DECLINED':
    case 'DECLINING':
      return const Color(0xFFDC2626);
    default:
      return const Color(0xFF64748B);
  }
}

String formatDateShort(dynamic raw) {
  if (raw == null) return '-';
  final dt = DateTime.tryParse(raw.toString());
  if (dt == null) return raw.toString();
  final local = dt.toLocal();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  final h = local.hour.toString().padLeft(2, '0');
  final m = local.minute.toString().padLeft(2, '0');
  return '${local.day} ${months[local.month - 1]} ${local.year}, $h:$m';
}
