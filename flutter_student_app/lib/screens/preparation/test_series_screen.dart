import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class TestSeriesScreen extends StatefulWidget {
  const TestSeriesScreen({super.key});

  @override
  State<TestSeriesScreen> createState() => _TestSeriesScreenState();
}

class _TestSeriesScreenState extends State<TestSeriesScreen> {
  static const _tabs = [
    ('available', 'Available'),
    ('enrolled', 'Enrolled'),
    ('in_progress', 'In Progress'),
    ('completed', 'Completed'),
    ('upcoming', 'Upcoming'),
  ];

  Map<String, dynamic>? _dashboard;
  String _activeTab = 'available';
  String _search = '';
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadDashboard();
  }

  Future<void> _loadDashboard() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final data = await service.getTestSeriesDashboard(search: _search);
      if (!mounted) return;
      setState(() {
        _dashboard = data;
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

  Future<void> _enroll(String seriesId) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      await service.enrollInTestSeries(seriesId);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enrolled in test series')));
      await _loadDashboard();
      if (mounted) _openSeriesDetail(seriesId);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _openSeriesDetail(String seriesId) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final detail = await service.getTestSeriesDetail(seriesId);
      if (!mounted) return;
      showModalBottomSheet(
        context: context,
        isScrollControlled: true,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
        builder: (ctx) => _SeriesDetailSheet(
          detail: detail,
          onStartTest: (testItemId, title, duration) => _startSeriesTest(seriesId, testItemId, title, duration, ctx),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _startSeriesTest(
    String seriesId,
    String testItemId,
    String title,
    int durationMinutes,
    BuildContext sheetContext,
  ) async {
    Navigator.pop(sheetContext);
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final data = await service.startSeriesTest(seriesId, testItemId);
      if (!mounted) return;
      Navigator.pushNamed(context, '/preparation/take-test', arguments: {
        'attempt': data['attempt'],
        'questions': data['questions'],
        'mockTestTitle': title,
        'durationMinutes': durationMinutes,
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
        title: const Text('Test Series', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
        backgroundColor: Colors.white,
        elevation: 0,
        iconTheme: const IconThemeData(color: Color(0xFF1E293B)),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: TextField(
              decoration: InputDecoration(
                hintText: 'Search test series...',
                prefixIcon: const Icon(Icons.search),
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
              ),
              onSubmitted: (val) {
                _search = val;
                _loadDashboard();
              },
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: _tabs.map((t) {
                final selected = _activeTab == t.$1;
                final count = (_dashboard?[t.$1] as List?)?.length ?? 0;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text('${t.$2} ($count)', style: const TextStyle(fontSize: 12)),
                    selected: selected,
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
                    ? Step10ErrorState(message: _error!, onRetry: _loadDashboard)
                    : items.isEmpty
                        ? const Step10EmptyState(
                            icon: Icons.library_books_outlined,
                            title: 'No test series in this category',
                            subtitle: 'Check Available or Upcoming tabs to enroll.',
                          )
                        : RefreshIndicator(
                            onRefresh: _loadDashboard,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(16),
                              itemCount: items.length,
                              itemBuilder: (ctx, i) {
                                final s = Map<String, dynamic>.from(items[i] as Map);
                                final isEnrolled = s['is_enrolled'] == true || _activeTab == 'enrolled' || _activeTab == 'in_progress' || _activeTab == 'completed';
                                final totalTests = s['total_tests'] ?? (s['tests'] as List?)?.length ?? 0;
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
                                              child: Text((s['title'] ?? 'Test Series').toString(),
                                                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                            ),
                                            if (s['category'] != null)
                                              Step10StatusBadge(label: s['category'].toString(), color: const Color(0xFF4F46E5)),
                                          ],
                                        ),
                                        if ((s['description'] ?? '').toString().isNotEmpty) ...[
                                          const SizedBox(height: 6),
                                          Text(s['description'].toString(),
                                              maxLines: 2,
                                              overflow: TextOverflow.ellipsis,
                                              style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                                        ],
                                        const SizedBox(height: 10),
                                        Text('$totalTests Tests • ${s['difficulty_level'] ?? 'Mixed'}',
                                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF475569))),
                                        const SizedBox(height: 12),
                                        Row(
                                          children: [
                                            if (!isEnrolled)
                                              Expanded(
                                                child: ElevatedButton(
                                                  onPressed: () => _enroll(s['_id'].toString()),
                                                  child: const Text('Enroll'),
                                                ),
                                              ),
                                            if (!isEnrolled) const SizedBox(width: 10),
                                            Expanded(
                                              child: OutlinedButton(
                                                onPressed: () => _openSeriesDetail(s['_id'].toString()),
                                                child: const Text('View Tests'),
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

class _SeriesDetailSheet extends StatelessWidget {
  final Map<String, dynamic> detail;
  final void Function(String testItemId, String title, int durationMinutes) onStartTest;

  const _SeriesDetailSheet({required this.detail, required this.onStartTest});

  @override
  Widget build(BuildContext context) {
    final series = Map<String, dynamic>.from(detail['series'] as Map? ?? detail);
    final tests = List<dynamic>.from(detail['tests'] as List? ?? series['tests'] as List? ?? []);

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.7,
      maxChildSize: 0.92,
      builder: (ctx, controller) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text((series['title'] ?? 'Series Details').toString(),
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 12),
            Expanded(
              child: tests.isEmpty
                  ? const Center(child: Text('No tests added to this series yet.'))
                  : ListView.builder(
                      controller: controller,
                      itemCount: tests.length,
                      itemBuilder: (ctx, i) {
                        final item = Map<String, dynamic>.from(tests[i] as Map);
                        final mock = Map<String, dynamic>.from(item['mock_test_id'] as Map? ?? {});
                        final title = (item['title'] ?? mock['title'] ?? 'Test ${i + 1}').toString();
                        final duration = (mock['duration_minutes'] as num?)?.toInt() ?? 30;
                        final locked = item['is_locked'] == true;
                        return Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          child: ListTile(
                            leading: CircleAvatar(
                              backgroundColor: locked ? Colors.grey.shade200 : const Color(0xFFEEF2FF),
                              child: Icon(locked ? Icons.lock_outline : Icons.play_arrow_rounded,
                                  color: locked ? Colors.grey : const Color(0xFF4F46E5)),
                            ),
                            title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                            subtitle: Text('$duration min • ${item['status'] ?? (locked ? 'Locked' : 'Unlocked')}',
                                style: const TextStyle(fontSize: 12)),
                            trailing: locked
                                ? null
                                : ElevatedButton(
                                    onPressed: () => onStartTest(item['_id'].toString(), title, duration),
                                    child: const Text('Start'),
                                  ),
                          ),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
