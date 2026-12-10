import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class TestNotificationsScreen extends StatefulWidget {
  const TestNotificationsScreen({super.key});

  @override
  State<TestNotificationsScreen> createState() => _TestNotificationsScreenState();
}

class _TestNotificationsScreenState extends State<TestNotificationsScreen> {
  List<dynamic> _notifications = [];
  Map<String, dynamic> _prefs = {'reminders_enabled': true, 'email_enabled': true};
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final notifRes = await service.getTestNotifications();
      Map<String, dynamic>? prefRes;
      try {
        prefRes = await service.getNotificationPreferences();
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _notifications = List<dynamic>.from(notifRes['notifications'] as List? ?? notifRes['items'] as List? ?? []);
        if (prefRes?['preferences'] is Map) {
          _prefs = Map<String, dynamic>.from(prefRes!['preferences'] as Map);
        }
        _isLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _isLoading = false;
      });
    }
  }

  Future<void> _togglePref(String key) async {
    final nextVal = !(_prefs[key] == true);
    setState(() => _prefs[key] = nextVal);
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      await service.updateNotificationPreferences({key: nextVal});
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _markRead(String id) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      await service.markTestNotificationRead(id);
      _loadData();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Test Alerts & Preferences', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
        backgroundColor: Colors.white,
        elevation: 0,
        iconTheme: const IconThemeData(color: Color(0xFF1E293B)),
      ),
      body: _isLoading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Step10ErrorState(message: _error!, onRetry: _loadData)
              : RefreshIndicator(
                  onRefresh: _loadData,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      Card(
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                        child: Column(
                          children: [
                            SwitchListTile(
                              title: const Text('In-App Test Reminders', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                              subtitle: const Text('Receive alerts before scheduled tests start', style: TextStyle(fontSize: 12)),
                              value: _prefs['reminders_enabled'] == true,
                              onChanged: (_) => _togglePref('reminders_enabled'),
                            ),
                            const Divider(height: 1),
                            SwitchListTile(
                              title: const Text('Email Test Reminders', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                              subtitle: const Text('Receive email reminders for registered tests', style: TextStyle(fontSize: 12)),
                              value: _prefs['email_enabled'] == true,
                              onChanged: (_) => _togglePref('email_enabled'),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      const Text('Recent Test Notifications', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 10),
                      if (_notifications.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 24),
                          child: Step10EmptyState(
                            icon: Icons.notifications_none,
                            title: 'No test notifications',
                            subtitle: 'Reminders for scheduled tests and assignments will appear here.',
                          ),
                        )
                      else
                        ..._notifications.map((n) {
                          final item = Map<String, dynamic>.from(n as Map);
                          final isRead = item['is_read'] == true || item['read'] == true;
                          return Card(
                            margin: const EdgeInsets.only(bottom: 10),
                            color: isRead ? Colors.white : const Color(0xFFEEF2FF),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                            child: ListTile(
                              leading: Icon(
                                isRead ? Icons.notifications_none : Icons.notifications_active,
                                color: const Color(0xFF4F46E5),
                              ),
                              title: Text((item['title'] ?? 'Test Reminder').toString(),
                                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                              subtitle: Text(
                                '${item['message'] ?? ''}\n${formatDateShort(item['createdAt'] ?? item['scheduled_for'])}',
                                style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
                              ),
                              trailing: isRead
                                  ? null
                                  : TextButton(
                                      onPressed: () => _markRead(item['_id'].toString()),
                                      child: const Text('Mark Read'),
                                    ),
                            ),
                          );
                        }),
                    ],
                  ),
                ),
    );
  }
}
