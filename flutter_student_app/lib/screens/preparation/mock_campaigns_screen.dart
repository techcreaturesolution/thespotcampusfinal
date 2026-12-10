import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class MockCampaignsScreen extends StatefulWidget {
  const MockCampaignsScreen({super.key});

  @override
  State<MockCampaignsScreen> createState() => _MockCampaignsScreenState();
}

class _MockCampaignsScreenState extends State<MockCampaignsScreen> {
  static const _tabs = [
    ('available', 'Available'),
    ('registered', 'My Campaigns'),
    ('ongoing', 'Ongoing'),
    ('completed', 'Completed'),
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
      final data = await service.getMockCampaignsDashboard(search: _search);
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

  Future<void> _register(String campaignId) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      await service.registerMockCampaign(campaignId);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Registered for mock campaign')));
      _loadDashboard();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _openProgress(String campaignId) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final progress = await service.getMockCampaignProgress(campaignId);
      if (!mounted) return;
      showModalBottomSheet(
        context: context,
        isScrollControlled: true,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
        builder: (ctx) => _CampaignProgressSheet(
          campaignId: campaignId,
          progress: progress,
          onOfferResponse: (action) async {
            Navigator.pop(ctx);
            await _respondOffer(campaignId, action);
          },
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _respondOffer(String campaignId, String action) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      await service.respondMockOffer(campaignId, action);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Mock offer ${action.toLowerCase()}')));
      _loadDashboard();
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
        title: const Text('Mock Placement Campaigns', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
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
                hintText: 'Search mock campaigns...',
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
                    ? Step10ErrorState(message: _error!, onRetry: _loadDashboard)
                    : items.isEmpty
                        ? const Step10EmptyState(
                            icon: Icons.emoji_events_outlined,
                            title: 'No mock campaigns in this tab',
                            subtitle: 'Check Available campaigns to register for simulated placement drives.',
                          )
                        : RefreshIndicator(
                            onRefresh: _loadDashboard,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(16),
                              itemCount: items.length,
                              itemBuilder: (ctx, i) {
                                final c = Map<String, dynamic>.from(items[i] as Map);
                                final isReg = c['is_registered'] == true || _activeTab != 'available';
                                final status = (c['status'] ?? _activeTab.toUpperCase()).toString();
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
                                              child: Text((c['title'] ?? 'Mock Campaign').toString(),
                                                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                            ),
                                            Step10StatusBadge(label: status, color: step10StatusColor(status)),
                                          ],
                                        ),
                                        if ((c['description'] ?? '').toString().isNotEmpty) ...[
                                          const SizedBox(height: 6),
                                          Text(c['description'].toString(),
                                              maxLines: 2,
                                              overflow: TextOverflow.ellipsis,
                                              style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                                        ],
                                        const SizedBox(height: 8),
                                        Text('Starts: ${formatDateShort(c['start_date'])}',
                                            style: const TextStyle(fontSize: 12, color: Color(0xFF475569))),
                                        const SizedBox(height: 12),
                                        Row(
                                          children: [
                                            if (!isReg)
                                              Expanded(
                                                child: ElevatedButton(
                                                  onPressed: () => _register(c['_id'].toString()),
                                                  child: const Text('Register'),
                                                ),
                                              ),
                                            if (isReg)
                                              Expanded(
                                                child: OutlinedButton(
                                                  onPressed: () => _openProgress(c['_id'].toString()),
                                                  child: const Text('View Progress'),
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

class _CampaignProgressSheet extends StatelessWidget {
  final String campaignId;
  final Map<String, dynamic> progress;
  final Future<void> Function(String action) onOfferResponse;

  const _CampaignProgressSheet({
    required this.campaignId,
    required this.progress,
    required this.onOfferResponse,
  });

  @override
  Widget build(BuildContext context) {
    final stages = List<dynamic>.from(progress['stages'] as List? ?? []);
    final offer = progress['offer'] as Map?;

    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Campaign Progress', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          if (stages.isEmpty)
            const Text('No stages recorded yet.')
          else
            ...stages.map((s) {
              final st = Map<String, dynamic>.from(s as Map);
              final status = (st['status'] ?? 'PENDING').toString();
              return ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text((st['name'] ?? st['stage_name'] ?? 'Stage').toString(),
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                subtitle: Text((st['stage_type'] ?? '').toString(), style: const TextStyle(fontSize: 12)),
                trailing: Step10StatusBadge(label: status, color: step10StatusColor(status)),
              );
            }),
          if (offer != null && offer['status'] == 'PENDING') ...[
            const Divider(),
            Text('Simulated Mock Offer: ${offer['role_title'] ?? 'Candidate'}',
                style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: ElevatedButton(
                    onPressed: () => onOfferResponse('ACCEPTED'),
                    child: const Text('Accept Offer'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => onOfferResponse('DECLINED'),
                    child: const Text('Decline'),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
