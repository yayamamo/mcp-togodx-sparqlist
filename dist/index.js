#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import axios from 'axios';
// SPARQLet definitions loaded from your JSON file
const sparqlets = [
    {
        id: "backend_compound_chebi_classification_chebi",
        title: "ChEBI classification での分類",
        src: "# ChEBI classification での分類\n\n- backend SPARQLet\n  - ChEBI: application type, biological role, chemical role\n\n## Parameters\n\n* `root`\n  * default: 33232\n  * example: 33232 (Application type), 24432 (Biological role), 51086 (Chemical role)",
        params: [{
                name: "root",
                description: "",
                default: "33232",
                example: "33232 (Application type), 24432 (Biological role), 51086 (Chemical role)"
            }],
        "api-path": "/human/sparqlist/api/backend_compound_chebi_classification_chebi"
    },
    {
        id: "backend_compound_drug_development_phase_chembl",
        title: "ChEMBLを薬の開発フェーズで分類する",
        src: "# ChEMBLを薬の開発フェーズで分類する\n\n## Parameters\n* `i` (The last digit of CHEMBL IDs: 0..9)",
        params: [{
                name: "i",
                description: "(The last digit of CHEMBL IDs: 0..9)",
                default: "",
                example: ""
            }],
        "api-path": "/human/sparqlist/api/backend_compound_drug_development_phase_chembl"
    },
    {
        id: "backend_gene_expression_level_refex",
        title: "RefEx organ specific expression based on ROKU flag",
        src: "# RefEx organ specific expression based on ROKU flag\n\n- backend SPARQLet\n\n## Parameters\n\n* `negatively` (低発現)\n  * example: 1",
        params: [{
                name: "negatively",
                description: "(低発現)",
                default: "",
                example: "1"
            }],
        "api-path": "/human/sparqlist/api/backend_gene_expression_level_refex"
    },
    {
        id: "backend_gene_go_ncbigene",
        title: "NCBI Gene GO classification",
        src: "# NCBI Gene GO classification\n\n- backend SPARQLet\n\n## Parameters\n\n* `root` (type: GO) (Req.)\n  * default: GO_0005575\n  * example: GO_0008150 (biological process), GO_0005575 (cellular component), GO_0003674 (molecular function)",
        params: [{
                name: "root",
                description: "(type: GO) (Req.)",
                default: "GO_0005575",
                example: "GO_0008150 (biological process), GO_0005575 (cellular component), GO_0003674 (molecular function)"
            }],
        "api-path": "/human/sparqlist/api/backend_gene_go_ncbigene"
    },
    {
        id: "backend_gene_transcription_factors_chip_atlas",
        title: "Target genes of TFs in ChIP-Atlas",
        src: "# Target genes of TFs in ChIP-Atlas\n\nInput a ENSG ID of a TF and output a list of ENSG IDs of downstream genes\n\n## Parameters\n* `tfId` (type: ensembl gene ID (TF))\n  * example: ENSG00000275700,ENSG00000101544,ENSG00000048052",
        params: [{
                name: "tfId",
                description: "(type: ensembl gene ID (TF))",
                default: "",
                example: "ENSG00000275700,ENSG00000101544,ENSG00000048052"
            }],
        "api-path": "/human/sparqlist/api/backend_gene_transcription_factors_chip_atlas"
    }
];
const BASE_URL = 'https://togodx.dbcls.jp'; // SPARQLet API base URL
class SPARQLetServer {
    server;
    constructor() {
        this.server = new Server({
            name: 'sparqlet-server',
            version: '0.1.0',
        }, {
            capabilities: {
                tools: {},
            },
        });
        this.setupToolHandlers();
    }
    setupToolHandlers() {
        this.server.setRequestHandler(ListToolsRequestSchema, async () => {
            return {
                tools: sparqlets.map((sparqlet) => ({
                    name: sparqlet.id,
                    description: `${sparqlet.title}\n\n${this.getParameterDescription(sparqlet)}`,
                    inputSchema: {
                        type: 'object',
                        properties: this.buildParameterSchema(sparqlet.params),
                        required: sparqlet.params.filter(p => p.description.includes('(Req.)')).map(p => p.name)
                    }
                }))
            };
        });
        this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
            const { name, arguments: args } = request.params;
            const sparqlet = sparqlets.find(s => s.id === name);
            if (!sparqlet) {
                throw new Error(`Unknown tool: ${name}`);
            }
            try {
                const result = await this.callSPARQLet(sparqlet, args || {});
                return {
                    content: [
                        {
                            type: 'text',
                            text: JSON.stringify(result, null, 2)
                        }
                    ]
                };
            }
            catch (error) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Error calling ${name}: ${error instanceof Error ? error.message : String(error)}`
                        }
                    ],
                    isError: true
                };
            }
        });
    }
    getParameterDescription(sparqlet) {
        if (sparqlet.params.length === 0)
            return '';
        const paramDescs = sparqlet.params.map(param => {
            let desc = `- ${param.name}`;
            if (param.description)
                desc += `: ${param.description}`;
            if (param.default)
                desc += ` (default: ${param.default})`;
            if (param.example)
                desc += ` (example: ${param.example})`;
            return desc;
        });
        return `Parameters:\n${paramDescs.join('\n')}`;
    }
    buildParameterSchema(params) {
        const properties = {};
        for (const param of params) {
            properties[param.name] = {
                type: 'string',
                description: param.description || param.name,
                ...(param.default && { default: param.default })
            };
            if (param.example) {
                properties[param.name].examples = [param.example];
            }
        }
        return properties;
    }
    async callSPARQLet(sparqlet, args) {
        // Build query parameters
        const params = new URLSearchParams();
        // Set default values for parameters
        for (const param of sparqlet.params) {
            const value = args[param.name] || param.default;
            if (value) {
                params.append(param.name, value);
            }
        }
        const url = `${BASE_URL}${sparqlet["api-path"]}?${params.toString()}`;
        try {
            const response = await axios.get(url, {
                timeout: 30000, // 30 second timeout
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'SPARQLet-MCP-Server/0.1.0'
                }
            });
            return response.data;
        }
        catch (error) {
            if (axios.isAxiosError(error)) {
                throw new Error(`HTTP ${error.response?.status}: ${error.response?.statusText || error.message}`);
            }
            throw error;
        }
    }
    async run() {
        const transport = new StdioServerTransport();
        await this.server.connect(transport);
        console.error('SPARQLet MCP server running on stdio');
    }
}
const server = new SPARQLetServer();
server.run().catch(console.error);
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5kZXguanMiLCJzb3VyY2VSb290IjoiIiwic291cmNlcyI6WyIuLi9zcmMvaW5kZXgudHMiXSwibmFtZXMiOltdLCJtYXBwaW5ncyI6IjtBQUVBLE9BQU8sRUFBRSxNQUFNLEVBQUUsTUFBTSwyQ0FBMkMsQ0FBQztBQUNuRSxPQUFPLEVBQUUsb0JBQW9CLEVBQUUsTUFBTSwyQ0FBMkMsQ0FBQztBQUNqRixPQUFPLEVBQ0wscUJBQXFCLEVBQ3JCLHNCQUFzQixFQUd2QixNQUFNLG9DQUFvQyxDQUFDO0FBQzVDLE9BQU8sS0FBSyxNQUFNLE9BQU8sQ0FBQztBQWlCMUIsa0RBQWtEO0FBQ2xELE1BQU0sU0FBUyxHQUFlO0lBQzVCO1FBQ0UsRUFBRSxFQUFFLDZDQUE2QztRQUNqRCxLQUFLLEVBQUUsMkJBQTJCO1FBQ2xDLEdBQUcsRUFBRSx3UEFBd1A7UUFDN1AsTUFBTSxFQUFFLENBQUM7Z0JBQ1AsSUFBSSxFQUFFLE1BQU07Z0JBQ1osV0FBVyxFQUFFLEVBQUU7Z0JBQ2YsT0FBTyxFQUFFLE9BQU87Z0JBQ2hCLE9BQU8sRUFBRSwwRUFBMEU7YUFDcEYsQ0FBQztRQUNGLFVBQVUsRUFBRSxrRUFBa0U7S0FDL0U7SUFDRDtRQUNFLEVBQUUsRUFBRSxnREFBZ0Q7UUFDcEQsS0FBSyxFQUFFLHNCQUFzQjtRQUM3QixHQUFHLEVBQUUscUZBQXFGO1FBQzFGLE1BQU0sRUFBRSxDQUFDO2dCQUNQLElBQUksRUFBRSxHQUFHO2dCQUNULFdBQVcsRUFBRSxzQ0FBc0M7Z0JBQ25ELE9BQU8sRUFBRSxFQUFFO2dCQUNYLE9BQU8sRUFBRSxFQUFFO2FBQ1osQ0FBQztRQUNGLFVBQVUsRUFBRSxxRUFBcUU7S0FDbEY7SUFDRDtRQUNFLEVBQUUsRUFBRSxxQ0FBcUM7UUFDekMsS0FBSyxFQUFFLG9EQUFvRDtRQUMzRCxHQUFHLEVBQUUscUlBQXFJO1FBQzFJLE1BQU0sRUFBRSxDQUFDO2dCQUNQLElBQUksRUFBRSxZQUFZO2dCQUNsQixXQUFXLEVBQUUsT0FBTztnQkFDcEIsT0FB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