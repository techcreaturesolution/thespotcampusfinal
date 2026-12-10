import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class PracticeHubScreen extends StatefulWidget {
  const PracticeHubScreen({super.key});

  @override
  State<PracticeHubScreen> createState() => _PracticeHubScreenState();
}

class _PracticeHubScreenState extends State<PracticeHubScreen> {
  Map<String, dynamic>? _data;
  bool _isLoading = true;
  String? _error;
  String _statusFilter = '';
  String _typeFilter = '';
  String _search = '';
  int _page = 1;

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
      final res = await service.getPracticeDashboard(
        status: _statusFilter,
        activityType: _typeFilter,
        search: _search,
        page: _page,
      );
      if (!mounted) return;
      setState(() {
        _data = res;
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

  @override
  Widget build(BuildContext context) {
    final summary = Map<String, dynamic>.from(_data?['summary'] as Map? ?? {});
    final activitiesObj = Map<String, dynamic>.from(_data?['activities'] as Map? ?? {});
    final activities = List<dynamic>.from(activitiesObj['items'] as List? ?? []);
    final total = (activitiesObj['total'] as num?)?.toInt() ?? 0;
    final recommendations = List<dynamic>.from(_data?['recommendations'] as List? ?? []);

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Practice Hub', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
        backgroundColor: Colors.white,
        elevation: 0,
        iconTheme: const IconThemeData(color: Color(0xFF1E293B)),
        actions: [
          IconButton(
            tooltip: 'Test Alerts',
            icon: const Icon(Icons.notifications_active_outlined),
            onPressed: () => Navigator.pushNamed(context, '/preparation/test-notifications'),
          ),
        ],
      ),
      body: _isLoading && _data == null
          ? const Center(child: CircularProgressIndicator())
          : _error != null && _data == null
              ? Step10ErrorState(message: _error!, onRetry: _loadDashboard)
              : RefreshIndicator(
                  onRefresh: _loadDashboard,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      _buildSummaryGrid(summary),
                      const SizedBox(height: 20),
                      _buildQuickNavigation(context),
                      const SizedBox(height: 20),
                      if (recommendations.isNotEmpty) ...[
                        const Text('Recommended Focus', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xFF1E293B))),
                        const SizedBox(height: 10),
                        ...recommendations.take(3).map((rec) => Card(
                              margin: const EdgeInsets.only(bottom: 8),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                              child: ListTile(
                                leading: const Icon(Icons.lightbulb_outline, color: Color(0xFFF59E0B)),
                                title: Text((rec['title'] ?? rec['topic'] ?? 'Practice Area').toString(),
                                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                                subtitle: Text((rec['message'] ?? rec['reason'] ?? '').toString(),
                                    style: const TextStyle(fontSize: 12)),
                              ),
                            )),
                        const SizedBox(height: 16),
                      ],
                      const Text('All Practice Activities', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xFF1E293B))),
                      const SizedBox(height: 10),
                      TextField(
                        decoration: InputDecoration(
                          hintText: 'Search activities...',
                          prefixIcon: const Icon(Icons.search),
                          filled: true,
                          fillColor: Colors.white,
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        ),
                        onSubmitted: (val) {
                          _search = val;
                          _page = 1;
                          _loadDashboard();
                        },
                      ),
                      const SizedBox(height: 10),
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: ['', 'test_series', 'scheduled_test', 'company_mock', 'mock_campaign', 'assignment'].map((type) {
                            final selected = _typeFilter == type;
                            final label = type.isEmpty ? 'All Types' : type.replaceAll('_', ' ').toUpperCase();
                            return Padding(
                              padding: const EdgeInsets.only(right: 8),
                              child: ChoiceChip(
                                label: Text(label, style: const TextStyle(fontSize: 11)),
                                selected: selected,
                                onSelected: (_) {
                                  setState(() {
                                    _typeFilter = type;
                                    _page = 1;
                                  });
                                  _loadDashboard();
                                },
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      if (activities.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 24),
                          child: Step10EmptyState(
                            icon: Icons.assignment_outlined,
                            title: 'No practice activities found',
                            subtitle: 'Try clearing filters or explore Test Series and Company Mocks.',
                          ),
                        )
                      else
                        ...activities.map((item) => _buildActivityTile(item as Map<String, dynamic>)),
                      if (total > 10)
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            TextButton(
                              onPressed: _page > 1
                                  ? () {
                                      setState(() => _page--);
                                      _loadDashboard();
                                    }
                                  : null,
                              child: const Text('Previous'),
                            ),
                            Text('Page $_page', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                            TextButton(
                              onPressed: (_page * 10) < total
                                  ? () {
                                      setState(() => _page++);
                                      _loadDashboard();
                                    }
                                  : null,
                              child: const Text('Next'),
                            ),
                          ],
                        ),
                    ],
                  ),
                ),
    );
  }

  Widget _buildSummaryGrid(Map<String, dynamic> summary) {
    final cards = [
      ('Test Series', '${summary['active_test_series'] ?? summary['enrolled_series'] ?? 0}', const Color(0xFF4F46E5)),
      ('Scheduled', '${summary['upcoming_scheduled_tests'] ?? summary['scheduled_tests'] ?? 0}', const Color(0xFF0EA5E9)),
      ('Company Mocks', '${summary['company_mocks_attempted'] ?? summary['company_mocks'] ?? 0}', const Color(0xFF9333EA)),
      ('Assignments', '${summary['pending_assignments'] ?? summary['assignments'] ?? 0}', const Color(0xFFF59E0B)),
    ];
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      crossAxisSpacing: 12,
      mainAxisSpacing: 12,
      childAspectRatio: 2.1,
      children: cards.map((c) {
        return Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFF94A3B8).withValues(alpha: 0.1)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text(c.$1, style: const TextStyle(fontSize: 12, color: Color(0xFF64748B), fontWeight: FontWeight.w600)),
              const SizedBox(height: 4),
              Text(c.$2, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: c.$3)),
            ],
          ),
        );
      }).toList(),
    );
  }

  Widget _buildQuickNavigation(BuildContext context) {
    final links = [
      ('Test Series', '/preparation/test-series', Icons.library_books, const Color(0xFF4F46E5)),
      ('Scheduled', '/preparation/scheduled-tests', Icons.event_available, const Color(0xFF0EA5E9)),
      ('Company Mocks', '/preparation/company-mocks', Icons.business, const Color(0xFF9333EA)),
      ('Mock Campaigns', '/preparation/mock-campaigns', Icons.emoji_events, const Color(0xFF10B981)),
      ('Assignments', '/preparation/assignments', Icons.task_alt, const Color(0xFFF59E0B)),
      ('Section Stats', '/preparation/section-performance', Icons.bar_chart, const Color(0xFF3B82F6)),
      ('Improvement', '/preparation/improvement-reports', Icons.auto_graph, const Color(0xFFEC4899)),
      ('History', '/preparation/practice-history', Icons.history, const Color(0xFF64748B)),
    ];
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: links.map((l) {
        return ActionChip(
          avatar: Icon(l.$3, size: 16, color: l.$4),
          label: Text(l.$1, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
          backgroundColor: Colors.white,
          onPressed: () => Navigator.pushNamed(context, l.$2),
        );
      }).toList(),
    );
  }

  Widget _buildActivityTile(Map<String, dynamic> item) {
    final status = (item['status'] ?? 'PENDING').toString();
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: ListTile(
        title: Text((item['title'] ?? 'Practice Item').toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
        subtitle: Text(
          '${(item['activity_type'] ?? '').toString().replaceAll('_', ' ')} • Due: ${formatDateShort(item['due_date'] ?? item['scheduled_at'])}',
          style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
        ),
        trailing: Step10StatusBadge(label: status, color: step10StatusColor(status)),
        onTap: () {
          final route = switch ((item['activity_type'] ?? '').toString()) {
            'test_series' => '/preparation/test-series',
            'scheduled_test' => '/preparation/scheduled-tests',
            'company_mock' => '/preparation/company-mocks',
            'mock_campaign' => '/preparation/mock-campaigns',
            'assignment' => '/preparation/assignments',
            _ => null,
          };
          if (route != null) Navigator.pushNamed(context, route);
        },
      ),
    );
  }
}
