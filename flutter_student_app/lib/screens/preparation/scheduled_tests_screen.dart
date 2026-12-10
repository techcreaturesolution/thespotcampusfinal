import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class ScheduledTestsScreen extends StatefulWidget {
  const ScheduledTestsScreen({super.key});

  @override
  State<ScheduledTestsScreen> createState() => _ScheduledTestsScreenState();
}

class _ScheduledTestsScreenState extends State<ScheduledTestsScreen> {
  static const _tabs = [
    ('upcoming', 'Upcoming'),
    ('today', 'Today'),
    ('ongoing', 'Ongoing'),
    ('registered', 'Registered'),
    ('completed', 'Completed'),
    ('missed', 'Missed'),
  ];

  Map<String, dynamic>? _dashboard;
  Map<String, dynamic> _prefs = {'reminders_enabled': true, 'email_enabled': true};
  String _activeTab = 'upcoming';
  String _search = '';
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
      final dash = await service.getScheduledTestsDashboard(search: _search);
      Map<String, dynamic>? prefsRes;
      try {
        prefsRes = await service.getNotificationPreferences();
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _dashboard = dash;
        if (prefsRes?['preferences'] is Map) {
          _prefs = Map<String, dynamic>.from(prefsRes!['preferences'] as Map);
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

  Future<void> _register(String scheduleId) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      await service.registerScheduledTest(scheduleId);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Registered for scheduled test')));
      _loadData();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _cancel(String scheduleId) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      await service.cancelScheduledTestRegistration(scheduleId);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Registration cancelled')));
      _loadData();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _start(Map<String, dynamic> schedule) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final data = await service.startScheduledTest(schedule['_id'].toString());
      if (!mounted) return;
      Navigator.pushNamed(context, '/preparation/take-test', arguments: {
        'attempt': data['attempt'],
        'questions': data['questions'],
        'mockTestTitle': (schedule['title'] ?? 'Scheduled Test').toString(),
        'durationMinutes': (schedule['duration_minutes'] as num?)?.toInt() ?? 30,
        'remainingSeconds': data['remaining_seconds'],
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = List<dynamic>.from(_dashboard?[_activeTab] as List? ?? []);

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Scheduled Practice Tests', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
        backgroundColor: Colors.white,
        elevation: 0,
        iconTheme: const IconThemeData(color: Color(0xFF1E293B)),
      ),
      body: Column(
        children: [
          Container(
            margin: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
            child: Row(
              children: [
                const Icon(Icons.notifications_active_outlined, size: 18, color: Color(0xFF4F46E5)),
                const SizedBox(width: 8),
                const Expanded(child: Text('Test Reminders', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600))),
                Switch(
                  value: _prefs['reminders_enabled'] == true,
                  onChanged: (_) => _togglePref('reminders_enabled'),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
            child: TextField(
              decoration: InputDecoration(
                hintText: 'Search scheduled tests...',
                prefixIcon: const Icon(Icons.search),
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
              ),
              onSubmitted: (val) {
                _search = val;
                _loadData();
              },
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: _tabs.map((t) {
                final count = (_dashboard?[t.$1] as List?)?.length ?? 0;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text('${t.$2} ($count)', style: const TextStyle(fontSize: 12)),
                    selected: _activeTab == t.$1,
                    onSelected: (_) => setState(() => _activeTab = t.$1),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Step10ErrorState(message: _error!, onRetry: _loadData)
                    : items.isEmpty
                        ? const Step10EmptyState(
                            icon: Icons.event_busy_outlined,
                            title: 'No scheduled tests here',
                            subtitle: 'Check Upcoming or Registered tabs for active test windows.',
                          )
                        : RefreshIndicator(
                            onRefresh: _loadData,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(16),
                              itemCount: items.length,
                              itemBuilder: (ctx, i) {
                                final s = Map<String, dynamic>.from(items[i] as Map);
                                final isRegistered = s['is_registered'] == true || _activeTab == 'registered';
                                final canStart = s['can_start'] == true || _activeTab == 'ongoing';
                                final status = (s['status'] ?? _activeTab.toUpperCase()).toString();
                                return Card(
                                  margin: const EdgeInsets.only(bottom: 12),
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                  child: Padding(
                                    padding: const EdgeInsets.all(16),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Expanded(
                                              child: Text((s['title'] ?? 'Scheduled Test').toString(),
                                                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                                            ),
                                            Step10StatusBadge(label: status, color: step10StatusColor(status)),
                                          ],
                                        ),
                                        const SizedBox(height: 8),
                                        Text('Starts: ${formatDateShort(s['start_time'] ?? s['scheduled_at'])}',
                                            style: const TextStyle(fontSize: 12, color: Color(0xFF475569))),
                                        Text('Ends: ${formatDateShort(s['end_time'])} • ${s['duration_minutes'] ?? 30} min',
                                            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                                        const SizedBox(height: 12),
                                        Row(
                                          children: [
                                            if (!isRegistered && _activeTab == 'upcoming')
                                              Expanded(
                                                child: ElevatedButton(
                                                  onPressed: () => _register(s['_id'].toString()),
                                                  child: const Text('Register'),
                                                ),
                                              ),
                                            if (isRegistered && !canStart && _activeTab != 'completed')
                                              Expanded(
                                                child: OutlinedButton(
                                                  onPressed: () => _cancel(s['_id'].toString()),
                                                  child: const Text('Cancel Registration'),
                                                ),
                                              ),
                                            if (canStart)
                                              Expanded(
                                                child: ElevatedButton(
                                                  onPressed: () => _start(s),
                                                  child: const Text('Start Test'),
                                                ),
                                              ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}
