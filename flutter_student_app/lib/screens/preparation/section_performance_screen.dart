import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class SectionPerformanceScreen extends StatefulWidget {
  const SectionPerformanceScreen({super.key});

  @override
  State<SectionPerformanceScreen> createState() => _SectionPerformanceScreenState();
}

class _SectionPerformanceScreenState extends State<SectionPerformanceScreen> {
  Map<String, dynamic>? _report;
  String _difficulty = '';
  String _section = '';
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadPerformance();
  }

  Future<void> _loadPerformance() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final res = await service.getSectionPerformance(
        section: _section,
        difficulty: _difficulty,
      );
      if (!mounted) return;
      setState(() {
        _report = res;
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
    final summary = Map<String, dynamic>.from(_report?['summary'] as Map? ?? {});
    final sections = List<dynamic>.from(_report?['sections'] as List? ?? []);
    final topics = List<dynamic>.from(_report?['topics'] as List? ?? []);
    final diffs = List<dynamic>.from(_report?['difficulty_breakdown'] as List? ?? []);
    final recs = List<dynamic>.from(_report?['recommendations'] as List? ?? []);

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Section Performance', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
        backgroundColor: Colors.white,
        elevation: 0,
        iconTheme: const IconThemeData(color: Color(0xFF1E293B)),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    decoration: InputDecoration(
                      hintText: 'Filter by section...',
                      prefixIcon: const Icon(Icons.filter_list),
                      filled: true,
                      fillColor: Colors.white,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                    ),
                    onSubmitted: (val) {
                      _section = val;
                      _loadPerformance();
                    },
                  ),
                ),
                const SizedBox(width: 8),
                DropdownButton<String>(
                  value: _difficulty,
                  items: const [
                    DropdownMenuItem(value: '', child: Text('All')),
                    DropdownMenuItem(value: 'easy', child: Text('Easy')),
                    DropdownMenuItem(value: 'medium', child: Text('Medium')),
                    DropdownMenuItem(value: 'hard', child: Text('Hard')),
                  ],
                  onChanged: (val) {
                    setState(() => _difficulty = val ?? '');
                    _loadPerformance();
                  },
                ),
              ],
            ),
          ),
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Step10ErrorState(message: _error!, onRetry: _loadPerformance)
                    : sections.isEmpty && topics.isEmpty
                        ? const Step10EmptyState(
                            icon: Icons.bar_chart_outlined,
                            title: 'No section data yet',
                            subtitle: 'Complete mock tests or test series to unlock section analytics.',
                          )
                        : RefreshIndicator(
                            onRefresh: _loadPerformance,
                            child: ListView(
                              padding: const EdgeInsets.all(16),
                              children: [
                                Card(
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                  child: Padding(
                                    padding: const EdgeInsets.all(16),
                                    child: Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceAround,
                                      children: [
                                        _metric('Overall Accuracy', '${summary['overall_accuracy'] ?? 0}%'),
                                        _metric('Questions', '${summary['total_questions'] ?? 0}'),
                                        _metric('Sections', '${sections.length}'),
                                      ],
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 16),
                                const Text('Sections Breakdown', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                const SizedBox(height: 8),
                                ...sections.map((sec) {
                                  final s = Map<String, dynamic>.from(sec as Map);
                                  final acc = ((s['accuracy'] as num?)?.toDouble() ?? 0).clamp(0.0, 100.0);
                                  return Card(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                                    child: Padding(
                                      padding: const EdgeInsets.all(14),
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                            children: [
                                              Text((s['section'] ?? s['name'] ?? 'Section').toString(),
                                                  style: const TextStyle(fontWeight: FontWeight.w700)),
                                              Text('${acc.toStringAsFixed(1)}%',
                                                  style: const TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF4F46E5))),
                                            ],
                                          ),
                                          const SizedBox(height: 8),
                                          LinearProgressIndicator(value: acc / 100.0, minHeight: 6),
                                          const SizedBox(height: 6),
                                          Text('Attempted: ${s['attempted'] ?? 0} • Correct: ${s['correct'] ?? 0}',
                                              style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                                        ],
                                      ),
                                    ),
                                  );
                                }),
                                if (diffs.isNotEmpty) ...[
                                  const SizedBox(height: 12),
                                  const Text('Difficulty Breakdown', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                  const SizedBox(height: 8),
                                  ...diffs.map((d) => ListTile(
                                        title: Text((d['difficulty'] ?? '').toString().toUpperCase()),
                                        trailing: Text('${d['accuracy'] ?? 0}% (${d['correct'] ?? 0}/${d['total'] ?? 0})'),
                                      )),
                                ],
                                if (recs.isNotEmpty) ...[
                                  const SizedBox(height: 12),
                                  const Text('Recommendations', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                  const SizedBox(height: 8),
                                  ...recs.map((r) => Card(
                                        child: ListTile(
                                          leading: const Icon(Icons.tips_and_updates_outlined, color: Color(0xFFF59E0B)),
                                          title: Text((r['message'] ?? r['title'] ?? r).toString(),
                                              style: const TextStyle(fontSize: 13)),
                                        ),
                                      )),
                                ],
                              ],
                            ),
                          ),
          ),
        ],
      ),
    );
  }

  Widget _metric(String label, String value) {
    return Column(
      children: [
        Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: Color(0xFF4F46E5))),
        const SizedBox(height: 4),
        Text(label, style: const TextStyle(fontSize: 11, color: Color(0xFF64748B))),
      ],
    );
  }
}
