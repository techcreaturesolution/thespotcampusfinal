import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class PracticeHistoryScreen extends StatefulWidget {
  const PracticeHistoryScreen({super.key});

  @override
  State<PracticeHistoryScreen> createState() => _PracticeHistoryScreenState();
}

class _PracticeHistoryScreenState extends State<PracticeHistoryScreen> {
  Map<String, dynamic>? _data;
  String _activityType = '';
  String _search = '';
  int _page = 1;
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadHistory();
  }

  Future<void> _loadHistory() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final res = await service.getPracticeHistory(
        activityType: _activityType,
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
    final timeline = Map<String, dynamic>.from(_data?['timeline'] as Map? ?? {});
    final items = List<dynamic>.from(timeline['items'] as List? ?? []);
    final total = (timeline['total'] as num?)?.toInt() ?? 0;

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Practice History', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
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
                hintText: 'Search practice history...',
                prefixIcon: const Icon(Icons.search),
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
              ),
              onSubmitted: (val) {
                _search = val;
                _page = 1;
                _loadHistory();
              },
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: ['', 'mock_test', 'test_series', 'scheduled_test', 'company_mock', 'assignment'].map((type) {
                final label = type.isEmpty ? 'All' : type.replaceAll('_', ' ').toUpperCase();
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(label, style: const TextStyle(fontSize: 11)),
                    selected: _activityType == type,
                    onSelected: (_) {
                      setState(() {
                        _activityType = type;
                        _page = 1;
                      });
                      _loadHistory();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Step10ErrorState(message: _error!, onRetry: _loadHistory)
                    : items.isEmpty
                        ? const Step10EmptyState(
                            icon: Icons.history_outlined,
                            title: 'No practice history yet',
                            subtitle: 'Your completed tests, series, and assignments will appear here.',
                          )
                        : RefreshIndicator(
                            onRefresh: _loadHistory,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(16),
                              itemCount: items.length + (total > 15 ? 1 : 0),
                              itemBuilder: (ctx, i) {
                                if (i == items.length) {
                                  return Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      TextButton(
                                        onPressed: _page > 1
                                            ? () {
                                                setState(() => _page--);
                                                _loadHistory();
                                              }
                                            : null,
                                        child: const Text('Previous'),
                                      ),
                                      Text('Page $_page', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                                      TextButton(
                                        onPressed: (_page * 15) < total
                                            ? () {
                                                setState(() => _page++);
                                                _loadHistory();
                                              }
                                            : null,
                                        child: const Text('Next'),
                                      ),
                                    ],
                                  );
                                }
                                final h = Map<String, dynamic>.from(items[i] as Map);
                                final status = (h['status'] ?? 'COMPLETED').toString();
                                return Card(
                                  margin: const EdgeInsets.only(bottom: 10),
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                                  child: ListTile(
                                    title: Text((h['title'] ?? 'Practice Activity').toString(),
                                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                                    subtitle: Text(
                                      '${(h['activity_type'] ?? '').toString().replaceAll('_', ' ')} • ${formatDateShort(h['activity_date'] ?? h['createdAt'])}',
                                      style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                                    ),
                                    trailing: Column(
                                      mainAxisAlignment: MainAxisAlignment.center,
                                      crossAxisAlignment: CrossAxisAlignment.end,
                                      children: [
                                        Step10StatusBadge(label: status, color: step10StatusColor(status)),
                                        if (h['accuracy'] != null) ...[
                                          const SizedBox(height: 4),
                                          Text('${h['accuracy']}%',
                                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                                        ],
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
